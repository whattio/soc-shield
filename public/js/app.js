/**
 * whatt.io Substances of Concern (SoC) Frontend Application Logic
 */

let currentCategory = 'ALL';
let currentRegulatoryList = null;
let currentLens = 'all'; // 'all' | 'standard' | 'development' | 'export'
let currentSeverity = null; // null | 0 | 1 | 2
let currentAlertLevel = null; // null | 'CRITICAL' | 'STRATEGIC' | 'REGIONAL' | 'NOMINAL'
let currentSearch = '';
let searchDebounceTimer = null;
let currentSubstances = [];
let activeSubstance = null;
let builderSelectedSocs = [];
let currentView = 'substances';

// Optional Admin Mode (for self-hosted admin endpoints when ADMIN_API_KEY is configured)
const ADMIN_STORAGE_KEY = 'whattio_asgaard_admin_key';
function getAdminKey() {
  const urlParams = new URLSearchParams(window.location.search);
  const urlKey = urlParams.get('admin') || urlParams.get('key');
  if (urlKey) {
    try { localStorage.setItem(ADMIN_STORAGE_KEY, urlKey); } catch (_) {}
    return urlKey;
  }
  try {
    return localStorage.getItem(ADMIN_STORAGE_KEY) || null;
  } catch (_) {
    return null;
  }
}
function isAdminMode() {
  return !!getAdminKey();
}
window.setAdminKey = function(key) {
  try {
    if (key) localStorage.setItem(ADMIN_STORAGE_KEY, key);
    else localStorage.removeItem(ADMIN_STORAGE_KEY);
    location.reload();
  } catch (_) {}
};

// Progressive loading & pagination state
let currentSubstancesOffset = 0;
let currentSubstancesTotal = 0;
let isLoadingBatch = false;
let BATCH_LIMIT = 60;

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
  initEventListeners();
  initInfiniteScroll();
  loadStats();
  loadSubstances(true);
  loadDppProductsFleet();
});

// Setup infinite scroll observer
function initInfiniteScroll() {
  const sentinel = document.getElementById('grid-scroll-sentinel');
  if (sentinel && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !isLoadingBatch && currentSubstances.length < currentSubstancesTotal && currentSubstances.length > 0) {
        loadSubstances(false);
      }
    }, { rootMargin: '600px' });
    observer.observe(sentinel);
  }

  const loadMoreBtn = document.getElementById('btn-load-more');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      if (!isLoadingBatch && currentSubstances.length < currentSubstancesTotal) {
        loadSubstances(false);
      }
    });
  }
}

// Setup event listeners
function initEventListeners() {
  // Search input with debounce
  const searchInput = document.getElementById('search-input');
  searchInput.addEventListener('input', (e) => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      currentSearch = e.target.value.trim();
      loadSubstances(true);
    }, 250);
  });

  // Project: SOC-Shield Multi-Regional Lens Buttons
  const lensButtons = document.querySelectorAll('.lens-btn');
  lensButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      if (currentView !== 'substances') switchView('substances');
      lensButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentLens = btn.dataset.lens || 'all';
      loadSubstances(true);
    });
  });

  // Project: SOC-Shield Severity Quick Toggles
  const sevPills = document.querySelectorAll('.severity-pill[data-severity], .severity-pill[data-alert-level]');
  sevPills.forEach(pill => {
    pill.addEventListener('click', () => {
      if (currentView !== 'substances') switchView('substances');
      const isAlreadyActive = pill.classList.contains('active');
      sevPills.forEach(p => p.classList.remove('active'));

      if (isAlreadyActive) {
        currentSeverity = null;
        currentAlertLevel = null;
      } else {
        pill.classList.add('active');
        if (pill.dataset.severity !== undefined) {
          currentSeverity = Number(pill.dataset.severity);
          currentAlertLevel = null;
        } else if (pill.dataset.alertLevel) {
          currentAlertLevel = pill.dataset.alertLevel;
          currentSeverity = null;
        }
      }
      loadSubstances(true);
    });
  });

  const btnResetShield = document.getElementById('btn-reset-shield-filters');
  if (btnResetShield) {
    btnResetShield.addEventListener('click', () => {
      lensButtons.forEach(b => b.classList.remove('active'));
      const allLensBtn = document.getElementById('lens-all');
      if (allLensBtn) allLensBtn.classList.add('active');
      currentLens = 'all';

      sevPills.forEach(p => p.classList.remove('active'));
      currentSeverity = null;
      currentAlertLevel = null;

      loadSubstances(true);
    });
  }

  // Filter chips
  const filterChips = document.querySelectorAll('.filter-chip');
  const hudMetrics = document.querySelectorAll('.hud-metric');

  filterChips.forEach(chip => {
    chip.addEventListener('click', () => {
      filterChips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentCategory = chip.dataset.category;
      currentRegulatoryList = null;

      // Sync corresponding HUD metric card
      hudMetrics.forEach(m => m.classList.remove('active'));
      if (currentCategory === 'ALL') {
        const totalMetric = document.querySelector('.hud-metric[data-filter-type="ALL"]');
        if (totalMetric) totalMetric.classList.add('active');
      } else if (currentCategory === 'SVHC') {
        const svhcMetric = document.querySelector('.hud-metric[data-filter-val="SVHC"]');
        if (svhcMetric) svhcMetric.classList.add('active');
      } else if (currentCategory === 'PFAS_FOREVER_CHEMICAL') {
        const pfasMetric = document.querySelector('.hud-metric[data-filter-val="PFAS"]');
        if (pfasMetric) pfasMetric.classList.add('active');
      } else if (currentCategory === 'CMR_1A_1B') {
        const cmrMetric = document.querySelector('.hud-metric[data-filter-val="CMR"]');
        if (cmrMetric) cmrMetric.classList.add('active');
      }

      loadSubstances(true);
    });
  });

  // HUD Metric Interactive Filter Tiles
  hudMetrics.forEach(metric => {
    metric.addEventListener('click', () => {
      // If user is currently in Products Fleet view, switch back to Substances view
      if (currentView !== 'substances') {
        switchView('substances');
      }

      const filterType = metric.dataset.filterType;
      const filterVal = metric.dataset.filterVal;

      // Clicking an already-active filter toggles it off and resets to ALL
      if (metric.classList.contains('active') && filterType !== 'ALL') {
        resetToAllSubstances();
        return;
      }

      hudMetrics.forEach(m => m.classList.remove('active'));
      metric.classList.add('active');

      if (filterType === 'ALL') {
        currentCategory = 'ALL';
        currentRegulatoryList = null;
        filterChips.forEach(c => c.classList.toggle('active', c.dataset.category === 'ALL'));
      } else if (filterType === 'LIST') {
        currentRegulatoryList = filterVal;
        currentCategory = 'ALL';

        // Sync filter chips if a matching chip exists
        filterChips.forEach(c => {
          const match = (filterVal === 'SVHC' && c.dataset.category === 'SVHC') ||
                        (filterVal === 'PFAS' && c.dataset.category === 'PFAS_FOREVER_CHEMICAL') ||
                        (filterVal === 'CMR' && c.dataset.category === 'CMR_1A_1B');
          c.classList.toggle('active', match);
        });
      }

      loadSubstances(true);
    });
  });

  function resetToAllSubstances() {
    hudMetrics.forEach(m => m.classList.remove('active'));
    const totalMetric = document.querySelector('.hud-metric[data-filter-type="ALL"]');
    if (totalMetric) totalMetric.classList.add('active');
    currentCategory = 'ALL';
    currentRegulatoryList = null;
    filterChips.forEach(c => c.classList.toggle('active', c.dataset.category === 'ALL'));
    loadSubstances(true);
  }

  // Modal tab buttons
  const tabBtns = document.querySelectorAll('.modal-tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const targetId = btn.dataset.tab;
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      const targetPane = document.getElementById(targetId);
      if (targetPane) targetPane.classList.add('active');
    });
  });

  // Modals open/close
  setupModal('modal-dossier', 'btn-close-dossier');
  setupModal('modal-compliance', 'btn-close-compliance', 'btn-open-compliance');
  setupModal('modal-enrich', 'btn-close-enrich', 'btn-open-enrich');
  setupModal('modal-mcp', 'btn-close-mcp');
  const btnOpenMcp = document.getElementById('btn-open-mcp');
  if (btnOpenMcp) {
    btnOpenMcp.addEventListener('click', () => {
      switchView('developer');
      const mcpSec = document.getElementById('dev-section-mcp');
      if (mcpSec) mcpSec.scrollIntoView({ behavior: 'smooth' });
    });
  }
  setupModal('modal-builder', 'btn-close-builder');
  setupModal('modal-product-passport', 'btn-close-product-passport');

  // View switcher
  document.getElementById('view-switch-substances').addEventListener('click', () => switchView('substances'));
  document.getElementById('view-switch-products').addEventListener('click', () => switchView('products'));
  const btnDev = document.getElementById('view-switch-developer');
  if (btnDev) {
    btnDev.addEventListener('click', () => switchView('developer'));
  }

  const consoleMethodSelect = document.getElementById('console-method');
  if (consoleMethodSelect) {
    consoleMethodSelect.addEventListener('change', (e) => {
      const bodyContainer = document.getElementById('console-body-container');
      if (bodyContainer) {
        bodyContainer.style.display = (e.target.value === 'POST' || e.target.value === 'PUT') ? 'block' : 'none';
      }
    });
  }

  // DPP Builder tray & modal
  document.getElementById('btn-open-builder-modal').addEventListener('click', openBuilderModal);
  document.getElementById('btn-clear-builder').addEventListener('click', clearBuilder);
  document.getElementById('btn-submit-builder').addEventListener('click', submitBuilderInjection);
  document.getElementById('btn-quick-new-product').addEventListener('click', () => {
    if (builderSelectedSocs.length === 0 && currentSubstances.length > 0) {
      toggleBuilderSubstance(currentSubstances[0].identifiers.cas_number);
    }
    openBuilderModal();
  });

  // Copy builder JSON-LD
  document.getElementById('btn-copy-builder-json').addEventListener('click', () => {
    const text = document.getElementById('builder-json-preview').textContent;
    navigator.clipboard.writeText(text);
    const btn = document.getElementById('btn-copy-builder-json');
    btn.textContent = 'COPIED!';
    setTimeout(() => btn.textContent = 'COPY JSON-LD', 1500);
  });

  // BOM Compliance execution
  document.getElementById('btn-run-compliance').addEventListener('click', executeComplianceAudit);

  // Live Enrich execution
  document.getElementById('btn-execute-enrich').addEventListener('click', executeLiveEnrichment);

  // Export buttons
  const btnExportJson = document.getElementById('btn-export-json');
  if (btnExportJson) {
    btnExportJson.addEventListener('click', () => {
      if (!ensureAuthenticated('export chemical database records')) return;
      window.location.href = '/api/export?format=json';
    });
  }

  const btnExportCsv = document.getElementById('btn-export-csv');
  if (btnExportCsv) {
    btnExportCsv.addEventListener('click', () => {
      if (!ensureAuthenticated('export chemical database records')) return;
      window.location.href = '/api/export?format=csv';
    });
  }
}

function setupModal(modalId, closeBtnId, openBtnId = null) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  const closeBtn = document.getElementById(closeBtnId);
  if (closeBtn) {
    closeBtn.addEventListener('click', () => modal.classList.remove('active'));
  }
  if (openBtnId) {
    const openBtn = document.getElementById(openBtnId);
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        if (openBtnId === 'btn-open-compliance' || openBtnId === 'btn-open-enrich') {
          if (!ensureAuthenticated(openBtnId === 'btn-open-compliance' ? 'run Bill of Materials compliance audits' : 'ingest new chemicals')) {
            return;
          }
        }
        modal.classList.add('active');
      });
    }
  }
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('active');
  });
}

// Fetch and render HUD statistics & SOC-Shield Lens Counters
async function loadStats() {
  try {
    const res = await fetch('/api/stats');
    const data = await res.json();
    if (!data.success) return;

    const total = data.total_substances || data.stats?.total_substances || 0;
    const b = data.breakdown || data.stats?.breakdown || {};
    document.getElementById('stat-total').textContent = total.toLocaleString();
    document.getElementById('stat-svhc').textContent = (b.echa_svhc || 0).toLocaleString();
    document.getElementById('stat-prio').textContent = (b.prio_phase_out || 0).toLocaleString();
    document.getElementById('stat-pfas').textContent = (b.pfas_forever_chemicals || 0).toLocaleString();
    document.getElementById('stat-carc').textContent = (b.carcinogens_cmr || 0).toLocaleString();
    document.getElementById('stat-rohs').textContent = (b.rohs_restricted || 0).toLocaleString();

    // Populate SOC-Shield Lens and Severity Counters
    const s = data.shield_statistics || {};
    const lc = s.lens_counts || {};
    const sb = s.severity_breakdown || {};

    const elStandard = document.getElementById('lens-count-standard');
    if (elStandard) elStandard.textContent = (lc.standard_lens || 2212).toLocaleString();
    const elDev = document.getElementById('lens-count-development');
    if (elDev) elDev.textContent = (lc.development_lens || 2824).toLocaleString();
    const elExport = document.getElementById('lens-count-export');
    if (elExport) elExport.textContent = (lc.export_lens || 3356).toLocaleString();
    const elAll = document.getElementById('lens-count-all');
    if (elAll) elAll.textContent = (lc.all_catalog || total).toLocaleString();

    const elSev2 = document.getElementById('sev-count-2');
    if (elSev2) elSev2.textContent = (sb.severity_2_legal_risk || 2212).toLocaleString();
    const elSevStrat = document.getElementById('sev-count-strat');
    if (elSevStrat) elSevStrat.textContent = (sb.severity_1_strategic_risk || 612).toLocaleString();
    const elSevReg = document.getElementById('sev-count-reg');
    if (elSevReg) elSevReg.textContent = (sb.severity_1_regional_risk || 532).toLocaleString();
    const elSev0 = document.getElementById('sev-count-0');
    if (elSev0) elSev0.textContent = (sb.severity_0_nominal || 1054).toLocaleString();

    // Update Header Provenance Snapshot
    if (data.provenance) {
      const pVer = document.getElementById('header-prov-version');
      if (pVer) pVer.textContent = `v${data.provenance.database_version}`;
      const pDate = document.getElementById('header-prov-date');
      if (pDate && data.provenance.last_aggregated_at) {
        const d = new Date(data.provenance.last_aggregated_at);
        pDate.textContent = `SYNCED ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase()}`;
      }
    }
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

// Helper: Create single substance card DOM element with SOC-Shield Multi-Regional badges
function createSubstanceCardElement(sub) {
  const card = document.createElement('div');
  
  const profile = sub.risk_profile || {};
  const sevScore = sub.severity_score !== undefined ? sub.severity_score : (profile.severity_score || 0);
  const alertLvl = sub.alert_level || profile.alert_level || 'NOMINAL';

  // Apply card glow based on Severity
  let cardSevClass = '';
  if (sevScore === 2) cardSevClass = 'card-sev-2';
  else if (alertLvl === 'STRATEGIC') cardSevClass = 'card-sev-1-strat';
  else if (alertLvl === 'REGIONAL') cardSevClass = 'card-sev-1-reg';
  card.className = `substance-card ${cardSevClass}`.trim();

  const isSvhc = !!sub.regulatory_status?.echa_svhc?.is_listed;
  const isPfas = (sub.concern_categories || []).includes('PFAS_FOREVER_CHEMICAL');
  const prioLevel = sub.prio_status?.priority_level || 'None';
  const isRohs = !!sub.regulatory_status?.rohs_restricted?.is_restricted;
  const isCarc = (sub.concern_categories || []).includes('CMR_1A_1B');

  // Severity pill
  let sevBadgeHtml = '';
  if (sevScore === 2) {
    sevBadgeHtml = `<span class="severity-pill-badge sev-2" title="Tier 1 Legal Risk: Prohibited or restricted under EU REACH SVHC / RoHS / POPs">🔴 LEGAL RISK</span>`;
  } else if (alertLvl === 'STRATEGIC') {
    sevBadgeHtml = `<span class="severity-pill-badge sev-1-strat" title="Tier 2 Strategic Warning: KemI PRIO pre-emptive phase-out target (18-24 mo substitute recommended)">🟡 STRATEGIC RISK</span>`;
  } else if (alertLvl === 'REGIONAL') {
    sevBadgeHtml = `<span class="severity-pill-badge sev-1-reg" title="Tier 3 Regional Warning: California Prop 65 warning label required for US market">🟣 REGIONAL RISK</span>`;
  } else {
    sevBadgeHtml = `<span class="severity-pill-badge sev-0" title="Nominal: Meets baseline chemical criteria">🟢 NOMINAL</span>`;
  }

  // Tag pills
  const tagHtml = [];
  if (isSvhc) tagHtml.push(`<span class="tag-pill tag-svhc">REACH SVHC</span>`);
  if (prioLevel === 'Phase-out') tagHtml.push(`<span class="tag-pill tag-prio">PRIO PHASE-OUT</span>`);
  if (isPfas) tagHtml.push(`<span class="tag-pill tag-pfas">PFAS</span>`);
  if (isRohs) tagHtml.push(`<span class="tag-pill tag-rohs">RoHS RESTRICTED</span>`);
  if (isCarc) tagHtml.push(`<span class="tag-pill tag-cmr">CMR 1A/1B</span>`);
  if ((sub.concern_categories || []).includes('ENDOCRINE_DISRUPTOR')) {
    tagHtml.push(`<span class="tag-pill tag-default" style="border-color: #ec4899; color: #ec4899;">ENDOCRINE DISRUPTOR</span>`);
  }
  if ((sub.concern_categories || []).includes('HEAVY_METAL')) {
    tagHtml.push(`<span class="tag-pill tag-default" style="border-color: #6366f1; color: #6366f1;">HEAVY METAL</span>`);
  }

  // Regional mini tags (Tier 1 🇪🇺, Tier 2 🇸🇪, Tier 3 🇺🇸)
  const isEuViol = profile.eu_compliance?.status === 'Action Required' || isSvhc || isRohs;
  const isPrioRisk = profile.se_strategic_warning?.is_pri_risk || prioLevel === 'Phase-out';
  const isProp65 = profile.us_market_readiness?.label_required;

  const regionTagsHtml = `
    <div class="region-tags-row">
      <span class="region-tag ${isEuViol ? 'flagged-eu' : ''}" title="Tier 1 EU Compliance Gate">🇪🇺 ${isEuViol ? 'EU BANNED/SVHC' : 'EU PASS'}</span>
      <span class="region-tag ${isPrioRisk ? 'flagged-se' : ''}" title="Tier 2 Sweden KemI PRIO Horizon Watch">🇸🇪 ${isPrioRisk ? 'PRIO PHASE-OUT' : 'SE CLEAR'}</span>
      <span class="region-tag ${isProp65 ? 'flagged-us' : ''}" title="Tier 3 USA Prop 65 Export Readiness">🇺🇸 ${isProp65 ? 'PROP 65 WARN' : 'US CLEAR'}</span>
    </div>
  `;

  // Specimen & 2D Structure Image Mapping
  const visual = getSpecimenVisual(sub);
  const imgUrl = encodeURI(visual.specimenUrl);

  card.innerHTML = `
    <div>
      <div class="card-top">
        <div class="card-identifiers">
          <span class="cas-badge">CAS ${sub.identifiers.cas_number}</span>
          <span class="ec-badge">${sub.identifiers.ec_number ? 'EC ' + sub.identifiers.ec_number : 'NO EC RECORD'}</span>
          ${sevBadgeHtml}
        </div>
        <div class="thumb-wrapper">
          <img class="structure-thumb is-ai-specimen" id="thumb-${sub.identifiers.cas_number}" src="${imgUrl}" alt="${sub.identifiers.preferred_name}" onerror="this.onerror=null; this.src='assets/molecule_placeholder.svg';">
        </div>
      </div>
      <div class="card-name" title="${sub.identifiers.preferred_name}">${sub.identifiers.preferred_name}</div>
      <div class="card-formula">${sub.identifiers.molecular_formula ? sub.identifiers.molecular_formula + (sub.identifiers.molecular_weight ? ' // ' + sub.identifiers.molecular_weight + ' g/mol' : '') : ''}</div>
      <div class="tag-pills">${tagHtml.slice(0, 4).join('')}</div>
      ${regionTagsHtml}
    </div>

    <div class="card-footer">
      <div class="sources-matrix-dots">
        <span class="source-dot ${sub.sources_provenance?.echa_chem?.linked ? 'active' : ''}" data-source="ECHA CHEM"></span>
        <span class="source-dot ${sub.sources_provenance?.kemi_prio?.linked ? 'active' : ''}" data-source="KemI PRIO"></span>
        <span class="source-dot ${sub.sources_provenance?.hsdb_pubchem?.linked ? 'active' : ''}" data-source="NIH HSDB"></span>
        <span class="source-dot ${sub.sources_provenance?.epa_comptox?.linked ? 'active' : ''}" data-source="EPA CompTox"></span>
        <span class="source-dot ${sub.sources_provenance?.epa_ecotox?.linked ? 'active' : ''}" data-source="EPA ECOTOX"></span>
        <span class="source-dot ${sub.sources_provenance?.risctox_istas?.linked ? 'active' : ''}" data-source="ISTAS RISCTOX"></span>
      </div>

      <div style="display: flex; gap: 6px; align-items: center;">
        <button class="btn-add-builder ${isBuilderSelected(sub.identifiers.cas_number) ? 'added' : ''}" onclick="toggleBuilderSubstance('${sub.identifiers.cas_number}', event)">
          ${isBuilderSelected(sub.identifiers.cas_number) ? '✓ ADDED' : '+ ADD TO DPP'}
        </button>
        <button class="tron-btn" style="padding: 5px 12px; font-size: 11px;" onclick="openDossier('${sub.identifiers.cas_number}')">
          INSPECT &rarr;
        </button>
      </div>
    </div>
  `;
  return card;
}

// Update the pagination toolbar status
function updatePaginationStatus() {
  const countLoaded = document.getElementById('count-loaded');
  if (countLoaded) countLoaded.textContent = currentSubstances.length.toLocaleString();
  const countTotal = document.getElementById('count-total');
  if (countTotal) countTotal.textContent = currentSubstancesTotal.toLocaleString();

  const footer = document.getElementById('grid-pagination-footer');
  const btnLoadMore = document.getElementById('btn-load-more');
  if (footer) {
    footer.style.display = currentSubstances.length === 0 ? 'none' : 'flex';
  }
  if (btnLoadMore) {
    if (currentSubstances.length >= currentSubstancesTotal) {
      btnLoadMore.style.display = 'none';
    } else {
      btnLoadMore.style.display = 'inline-flex';
      const remaining = currentSubstancesTotal - currentSubstances.length;
      btnLoadMore.innerHTML = `<span>⚡</span> LOAD NEXT BATCH (+${Math.min(BATCH_LIMIT, remaining)} SUBSTANCES)`;
    }
  }
}

// Fetch and render substance cards (Supports Progressive Loading, SOC-Shield Lenses & Severity)
async function loadSubstances(reset = true) {
  if (isLoadingBatch) return;
  isLoadingBatch = true;

  const grid = document.getElementById('substance-grid');
  const btnLoadMore = document.getElementById('btn-load-more');
  if (btnLoadMore) btnLoadMore.disabled = true;

  if (reset) {
    currentSubstancesOffset = 0;
    currentSubstances = [];
    grid.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; padding: 60px; color: var(--tron-cyan); font-family: var(--font-mono);">
        <div style="display: inline-block; animation: pulse 1.5s infinite;">⚡ RETRIEVING SUBSTANCES OF CONCERN...</div>
      </div>
    `;
  }

  try {
    const url = new URL('/api/substances', window.location.origin);
    if (currentSearch) url.searchParams.set('q', currentSearch);
    if (currentCategory && currentCategory !== 'ALL') url.searchParams.set('category', currentCategory);
    if (currentRegulatoryList) url.searchParams.set('list', currentRegulatoryList);
    if (currentLens && currentLens !== 'all') url.searchParams.set('lens', currentLens);
    if (currentSeverity !== null && currentSeverity !== undefined) url.searchParams.set('severity', String(currentSeverity));
    if (currentAlertLevel) url.searchParams.set('alert_level', currentAlertLevel);
    url.searchParams.set('limit', String(BATCH_LIMIT));
    url.searchParams.set('offset', String(currentSubstancesOffset));

    const res = await fetch(url);
    const data = await res.json();

    if (reset) grid.innerHTML = '';

    if (!data.success || !data.items || data.items.length === 0) {
      if (reset) {
        grid.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; padding: 60px; color: var(--text-muted); font-family: var(--font-mono);">
            NO MATCHING SUBSTANCES FOUND FOR "${currentSearch || currentRegulatoryList || currentCategory}".<br>
            <button class="tron-btn tron-btn-primary" style="margin-top: 16px;" onclick="document.getElementById('modal-enrich').classList.add('active'); document.getElementById('enrich-input').value = '${currentSearch}';">
              + FETCH &amp; INGEST "${currentSearch}" LIVE
            </button>
          </div>
        `;
        currentSubstancesTotal = 0;
      }
      updatePaginationStatus();
      isLoadingBatch = false;
      return;
    }

    currentSubstancesTotal = data.total || data.items.length;
    currentSubstances = reset ? data.items : currentSubstances.concat(data.items);
    currentSubstancesOffset += data.items.length;

    // Append rendered cards
    data.items.forEach(sub => {
      grid.appendChild(createSubstanceCardElement(sub));
    });

    updatePaginationStatus();

  } catch (err) {
    if (reset) {
      grid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 60px; color: var(--tron-crimson); font-family: var(--font-mono);">
          ERROR LOADING SUBSTANCE DATA: ${err.message}
        </div>
      `;
    }
  } finally {
    isLoadingBatch = false;
    if (btnLoadMore) btnLoadMore.disabled = false;
  }
}

// Determine physical presentation archetype for UI labels
function getSubstanceArchetype(substance) {
  const name = (substance.identifiers?.preferred_name || '').toLowerCase();
  const formula = substance.identifiers?.molecular_formula || '';
  const mw = substance.identifiers?.molecular_weight || 0;
  const categories = substance.concern_categories || [];

  if (name.includes('mercury') || formula === 'Hg') return 'LIQUID METAL // QUICKSILVER';
  if (name.includes('chromium vi') || name.includes('hexavalent') || name.includes('dichromate') || name.includes('chromate')) return 'MINERAL // PRISMATIC DICHROMATE';
  if (name.includes('cobalt')) return 'MINERAL // COBALT BLUE PRISM';
  if (name.includes('nickel')) return 'MINERAL // EMERALD HYDRATE';
  if (name.includes('copper')) return 'MINERAL // AZURE VITRIOL';
  if (name.includes('sulfur') || name.includes('sulphur') || formula === 'S') return 'MINERAL // VOLCANIC SULFUR';
  if (categories.includes('HEAVY_METAL') || name.includes('lead') || name.includes('cadmium') || ['Pb', 'Cd', 'As', 'Sb', 'Bi'].includes(formula)) return 'INGOT // PRECISION CUBE';
  if (name.includes('bisphenol') || name.includes('bpa') || name.includes('bpaf')) return 'FROST // OPTICAL GLASS SLIDE';
  if (name.includes('ptfe') || name.includes('pvdf') || name.includes('polymer') || name.includes('resin')) return 'POLYMER // RESIN PRILLS';
  if (categories.includes('PFAS_FOREVER_CHEMICAL') || name.includes('perfluoro') || name.includes('pfoa') || name.includes('pfos') || name.includes('genx')) return 'PFAS // HYDROPHOBIC DROPLET';
  if (categories.includes('VOC') || name.includes('benzene') || name.includes('toluene') || (mw > 0 && mw < 140)) return 'OPTICAL // QUARTZ CUVETTE';
  if (name.includes('phthalate') || name.includes('dehp') || name.includes('phosphate') || name.includes('tcep')) return 'SEALED // GLASS AMPOULE';
  if (name.includes('pyrene') || name.includes('anthracene') || name.includes('chrysene')) return 'LUMINESCENT // TABULAR FLAKES';
  return 'CRYSTAL // MINERAL CLUSTER';
}

function isCustomSpecimenUrl(url) {
  return Boolean(url && (
    url.includes('assets/specimens') ||
    url.includes('/specimen/')
  ));
}

function getSpecimenVisual(substance) {
  const raw2d = substance?.identifiers?.structure_2d_url || '';
  const cid = substance?.identifiers?.pubchem_cid;
  const structure2dUrl = (raw2d && !isCustomSpecimenUrl(raw2d))
    ? raw2d
    : (cid ? `https://pubchem.ncbi.nlm.nih.gov/image/imgsrv.fcgi?cid=${cid}&t=l` : null);

  if (substance?.identifiers?.specimen_image_url) {
    return {
      specimenUrl: substance.identifiers.specimen_image_url,
      structure2dUrl,
      label: getSubstanceArchetype(substance),
      isCustomSpecimen: true
    };
  }
  if (raw2d && isCustomSpecimenUrl(raw2d)) {
    return {
      specimenUrl: raw2d,
      structure2dUrl: cid ? `https://pubchem.ncbi.nlm.nih.gov/image/imgsrv.fcgi?cid=${cid}&t=l` : null,
      label: getSubstanceArchetype(substance),
      isCustomSpecimen: true
    };
  }

  const name = (substance?.identifiers?.preferred_name || '').toLowerCase();
  const formula = substance?.identifiers?.molecular_formula || '';
  const mw = Number(substance?.identifiers?.molecular_weight || 0);
  const categories = substance?.concern_categories || [];

  let file = null;
  if (name.includes('mercury') || formula === 'Hg') {
    file = 'liquid_metal.webp';
  } else if (name.includes('chromium vi') || name.includes('hexavalent') || name.includes('dichromate') || name.includes('chromate')) {
    file = 'mineral_dichromate.webp';
  } else if (name.includes('cobalt')) {
    file = 'mineral_cobalt.webp';
  } else if (name.includes('nickel')) {
    file = 'mineral_nickel.webp';
  } else if (name.includes('copper')) {
    file = 'mineral_copper.webp';
  } else if (name.includes('sulfur') || name.includes('sulphur') || formula === 'S' || formula === 'S8') {
    file = 'mineral_sulfur.webp';
  } else if (name.includes('lead') || formula === 'Pb') {
    file = 'metal_lead.webp';
  } else if (name.includes('arsenic') || formula === 'As') {
    file = 'metal_arsenic.webp';
  } else if (categories.includes('HEAVY_METAL') || name.includes('cadmium') || name.includes('antimony') || name.includes('bismuth') || ['Cd', 'Sb', 'Bi'].includes(formula)) {
    file = 'metal_silver.webp';
  } else if (name.includes('bisphenol') || name.includes('bpa') || name.includes('bps') || name.includes('bpaf')) {
    file = 'glass_slide_frost.webp';
  } else if (name.includes('ptfe') || name.includes('pvdf') || name.includes('teflon') || name.includes('polymer') || name.includes('resin') || name.includes('polyethylene') || name.includes('polypropylene')) {
    file = 'polymer_pellets.webp';
  } else if (categories.includes('PFAS_FOREVER_CHEMICAL') || name.includes('perfluoro') || name.includes('pfoa') || name.includes('pfos') || name.includes('genx') || name.includes('fluorotelomer') || name.includes('telomer') || name.includes('pfhxs') || name.includes('fluorinated') || name.includes('fluorooctan') || name.includes('fluoronon') || name.includes('fluorodecan') || name.includes('fluorohexan') || name.includes('fluorobutan') || name.includes('fluoroalkyl') || name.includes('fluorocarboxyl')) {
    file = 'pfas_droplet.webp';
  } else if (categories.includes('VOC') || name.includes('benzene') || name.includes('toluene') || name.includes('xylene') || name.includes('trichloro') || name.includes('dichloromethane') || name.includes('dioxane') || name.includes('formaldehyde') || name.includes('chloroform') || (mw > 0 && mw < 140)) {
    file = 'quartz_cuvette.webp';
  } else if (name.includes('phthalate') || name.includes('dehp') || name.includes('dbp') || name.includes('bbp') || name.includes('dibp') || name.includes('adipate') || name.includes('phosphate') || name.includes('tcep') || name.includes('tcpp') || name.includes('plasticizer') || name.includes('flame retardant') || name.includes('tin') || name.includes('biocide') || name.includes('chlorpyrifos') || name.includes('permethrin')) {
    file = 'sealed_ampoule.webp';
  } else if (name.includes('pyrene') || name.includes('anthracene') || name.includes('chrysene') || name.includes('fluorene') || name.includes('fluoranthene')) {
    file = 'luminescent_crystals.webp';
  } else if (name.includes('aniline') || name.includes('benzidine') || name.includes('toluidine') || name.includes('azo')) {
    file = 'vibrant_pigment.webp';
  } else {
    const seedKey = String(substance?.identifiers?.cas_number || substance?.identifiers?.preferred_name || '0');
    let hash = 0;
    for (let i = 0; i < seedKey.length; i++) {
      hash = ((hash << 5) - hash + seedKey.charCodeAt(i)) | 0;
    }
    file = (Math.abs(hash) % 2 === 0) ? 'crystal_cluster.webp' : 'crystalline_powder.webp';
  }

  return {
    specimenUrl: `assets/specimens/${file}`,
    structure2dUrl,
    label: getSubstanceArchetype(substance),
    isCustomSpecimen: false
  };
}

window.setDossierVisualMode = function(mode) {
  const visual = window.activeDossierVisual;
  const dossierImg = document.getElementById('dossier-img');
  const caption = document.getElementById('dossier-img-caption');
  const btnSpec = document.getElementById('btn-view-specimen');
  const btn2d = document.getElementById('btn-view-2d');
  if (!visual || !dossierImg) return;

  const show2d = mode === '2d' && Boolean(visual.structure2dUrl);
  dossierImg.onerror = function() { this.onerror = null; this.src = 'assets/molecule_placeholder.svg'; };

  if (show2d) {
    dossierImg.src = encodeURI(visual.structure2dUrl);
    dossierImg.classList.remove('is-ai-specimen');
    if (caption) {
      const formula = activeSubstance?.identifiers?.molecular_formula || 'PUBCHEM';
      caption.textContent = `2D STRUCTURE // ${formula}`;
    }
    if (btnSpec) btnSpec.classList.remove('active');
    if (btn2d) btn2d.classList.add('active');
  } else {
    dossierImg.src = encodeURI(visual.specimenUrl);
    dossierImg.classList.add('is-ai-specimen');
    if (caption) caption.textContent = `SPECIMEN // ${visual.label}`;
    if (btnSpec) btnSpec.classList.add('active');
    if (btn2d) btn2d.classList.remove('active');
  }
};

// Open and populate full Dossier Modal
window.openDossier = function(casNumber, retainTab = false) {
  if (!ensureAuthenticated('view full chemical regulatory dossiers and CIRPASS-2 digital product passports')) {
    return;
  }
  const substance = currentSubstances.find(s => s.identifiers.cas_number === casNumber) || activeSubstance;
  if (!substance) return;
  activeSubstance = substance;

  // Update Flipping Index Counter Badge
  const currentIndex = currentSubstances.findIndex(s => s.identifiers.cas_number === substance.identifiers.cas_number);
  const total = currentSubstances.length;
  const indexBadge = document.getElementById('dossier-card-index');
  if (indexBadge) {
    if (currentIndex >= 0 && total > 0) {
      indexBadge.textContent = `CARD ${currentIndex + 1} / ${total.toLocaleString()}`;
    } else {
      indexBadge.textContent = `SPECIMEN RECORD`;
    }
  }

  // Update Left Sidebar Mini Specs
  const sideFormula = document.getElementById('dossier-side-formula');
  if (sideFormula) sideFormula.textContent = substance.identifiers.molecular_formula || 'N/A';
  const sideMw = document.getElementById('dossier-side-mw');
  if (sideMw) sideMw.textContent = substance.identifiers.molecular_weight ? `${substance.identifiers.molecular_weight} g/mol` : 'N/A';

  // If not retaining tab, ensure default tab (Identity) is selected
  if (!retainTab) {
    const tabBtns = document.querySelectorAll('.dossier-nav-sidebar .modal-tab-btn');
    tabBtns.forEach(b => b.classList.remove('active'));
    const defaultBtn = document.querySelector('.dossier-nav-sidebar .modal-tab-btn[data-tab="tab-identity"]');
    if (defaultBtn) defaultBtn.classList.add('active');
    
    const panes = document.querySelectorAll('#modal-dossier .tab-pane');
    panes.forEach(p => p.classList.remove('active'));
    const identityPane = document.getElementById('tab-identity');
    if (identityPane) identityPane.classList.add('active');
  }

  // Title
  document.getElementById('dossier-title-name').textContent = substance.identifiers.preferred_name;
  document.getElementById('dossier-title-cas').textContent = `CAS ${substance.identifiers.cas_number}`;

  // Tab 1: Identity
  const visual = getSpecimenVisual(substance);
  window.activeDossierVisual = visual;

  const toggleBar = document.getElementById('dossier-visual-toggle');
  if (toggleBar) {
    toggleBar.style.display = visual.structure2dUrl ? 'flex' : 'none';
  }
  const wandBtn = document.getElementById('btn-dossier-wand');
  if (wandBtn) wandBtn.style.display = 'none';
  window.setDossierVisualMode('specimen');
  document.getElementById('dossier-formula-badge').textContent = substance.identifiers.molecular_formula || 'STRUCTURE RECORD';
  document.getElementById('dossier-pref-name').textContent = substance.identifiers.preferred_name;
  document.getElementById('dossier-iupac').textContent = substance.identifiers.iupac_name || 'N/A';
  document.getElementById('dossier-cas').textContent = substance.identifiers.cas_number;
  document.getElementById('dossier-ec').textContent = substance.identifiers.ec_number || 'None assigned';
  document.getElementById('dossier-formula').textContent = substance.identifiers.molecular_formula || 'N/A';
  document.getElementById('dossier-mw').textContent = substance.identifiers.molecular_weight ? `${substance.identifiers.molecular_weight} g/mol` : 'N/A';
  document.getElementById('dossier-smiles').textContent = substance.identifiers.canonical_smiles || 'N/A';
  document.getElementById('dossier-inchikey').textContent = substance.identifiers.inchikey || 'N/A';
  document.getElementById('dossier-cid').textContent = substance.identifiers.pubchem_cid || 'N/A';
  document.getElementById('dossier-dtxsid').textContent = substance.identifiers.dtxsid || 'Available via EPA CompTox mapping';
  document.getElementById('dossier-synonyms').textContent = (substance.identifiers.synonyms || []).slice(0, 10).join(', ') || 'None';

  // Tab 2: Regulatory
  const regTbody = document.getElementById('regulatory-tbody');
  regTbody.innerHTML = `
    <tr>
      <td><strong>EU REACH SVHC Candidate List</strong></td>
      <td><span class="tag-pill ${substance.regulatory_status?.echa_svhc?.is_listed ? 'tag-svhc' : 'tag-default'}">${substance.regulatory_status?.echa_svhc?.is_listed ? 'LISTED (CANDIDATE LIST)' : 'NOT LISTED'}</span></td>
      <td>${substance.regulatory_status?.echa_svhc?.reason || 'None reported'}${substance.regulatory_status?.echa_svhc?.inclusion_date ? ' (Inclusion: ' + substance.regulatory_status.echa_svhc.inclusion_date + ')' : ''}</td>
    </tr>
    <tr>
      <td><strong>REACH Annex XIV (Authorisation List)</strong></td>
      <td><span class="tag-pill ${substance.regulatory_status?.reach_annex_xiv?.is_listed ? 'tag-svhc' : 'tag-default'}">${substance.regulatory_status?.reach_annex_xiv?.is_listed ? 'ANNEX XIV MANDATORY AUTHORISATION' : 'NOT SUBJECT'}</span></td>
      <td>${substance.regulatory_status?.reach_annex_xiv?.sunset_date ? 'Sunset date: ' + substance.regulatory_status.reach_annex_xiv.sunset_date : 'No sunset date'}</td>
    </tr>
    <tr>
      <td><strong>REACH Annex XVII (Restriction List)</strong></td>
      <td><span class="tag-pill ${substance.regulatory_status?.reach_annex_xvii?.is_restricted ? 'tag-prio' : 'tag-default'}">${substance.regulatory_status?.reach_annex_xvii?.is_restricted ? 'RESTRICTED' : 'NOT RESTRICTED'}</span></td>
      <td>${substance.regulatory_status?.reach_annex_xvii?.condition_summary || 'No general consumer restrictions'}</td>
    </tr>
    <tr>
      <td><strong>EU RoHS 3 Directive (2015/863)</strong></td>
      <td><span class="tag-pill ${substance.regulatory_status?.rohs_restricted?.is_restricted ? 'tag-rohs' : 'tag-default'}">${substance.regulatory_status?.rohs_restricted?.is_restricted ? 'BANNED IN ELECTRONICS' : 'COMPLIANT'}</span></td>
      <td>${substance.regulatory_status?.rohs_restricted?.threshold || 'Not regulated under RoHS 10 substances'}</td>
    </tr>
    <tr>
      <td><strong>Stockholm Convention (POPs)</strong></td>
      <td><span class="tag-pill ${substance.regulatory_status?.stockholm_pop?.is_listed ? 'tag-svhc' : 'tag-default'}">${substance.regulatory_status?.stockholm_pop?.is_listed ? 'GLOBAL ELIMINATION (ANNEX ' + (substance.regulatory_status.stockholm_pop.annex || 'A') + ')' : 'NOT LISTED'}</span></td>
      <td>${substance.regulatory_status?.stockholm_pop?.is_listed ? 'Persistent Organic Pollutant prohibited globally' : 'None'}</td>
    </tr>
    <tr>
      <td><strong>Swedish KemI PRIO Priority</strong></td>
      <td><span class="tag-pill ${substance.prio_status?.priority_level === 'Phase-out' ? 'tag-prio' : (substance.prio_status?.priority_level === 'Priority risk-reduction' ? 'tag-svhc' : 'tag-default')}">${substance.prio_status?.priority_level || 'None'}</span></td>
      <td>${(substance.prio_status?.criteria_triggered || []).join('; ') || 'Standard criteria'}</td>
    </tr>
    <tr>
      <td><strong>US EPA TSCA Inventory</strong></td>
      <td><span class="tag-pill tag-default">${substance.regulatory_status?.us_tsca?.active ? 'ACTIVE INVENTORY' : 'NOT ACTIVE'}</span></td>
      <td>${substance.regulatory_status?.us_tsca?.section_6_risk ? 'EPA Section 6 Risk Management active' : 'Standard TSCA reporting'}</td>
    </tr>
    <tr>
      <td><strong>California Proposition 65</strong></td>
      <td><span class="tag-pill ${substance.regulatory_status?.california_prop65?.is_listed ? 'tag-svhc' : 'tag-default'}">${substance.regulatory_status?.california_prop65?.is_listed ? 'PROP 65 WARNING REQUIRED' : 'NOT LISTED'}</span></td>
      <td>${substance.regulatory_status?.california_prop65?.toxicity_type || 'None listed'}</td>
    </tr>
  `;

  // Tab 2b: SOC-Shield Multi-Regional Risk Profile
  const profile = substance.risk_profile || {};
  const sevScore = substance.severity_score !== undefined ? substance.severity_score : (profile.severity_score || 0);
  const alertLvl = substance.alert_level || profile.alert_level || 'NOMINAL';

  const shieldBadge = document.getElementById('dossier-shield-badge');
  if (shieldBadge) {
    if (sevScore === 2) {
      shieldBadge.textContent = 'SEV 2: LEGAL';
      shieldBadge.className = 'dossier-count-badge badge-legal';
    } else if (alertLvl === 'STRATEGIC') {
      shieldBadge.textContent = 'SEV 1: STRAT';
      shieldBadge.className = 'dossier-count-badge badge-strategic';
    } else if (alertLvl === 'REGIONAL') {
      shieldBadge.textContent = 'SEV 1: REG';
      shieldBadge.className = 'dossier-count-badge badge-regional';
    } else {
      shieldBadge.textContent = 'SEV 0: NOM';
      shieldBadge.className = 'dossier-count-badge badge-nominal';
    }
  }

  const elDossierSev = document.getElementById('shield-dossier-sev-badge');
  if (elDossierSev) {
    elDossierSev.className = `severity-pill-badge sev-${sevScore === 1 ? (alertLvl === 'STRATEGIC' ? '1-strat' : '1-reg') : sevScore}`;
    elDossierSev.textContent = sevScore === 2 ? 'SEVERITY 2: LEGAL RISK' : (sevScore === 1 ? `SEVERITY 1: ${alertLvl} RISK` : 'SEVERITY 0: NOMINAL / BENCHMARK');
  }

  const elDossierAlert = document.getElementById('shield-dossier-alert-badge');
  if (elDossierAlert) {
    elDossierAlert.className = `tag-pill ${sevScore === 2 ? 'tag-svhc' : (alertLvl === 'STRATEGIC' ? 'tag-prio' : 'tag-default')}`;
    elDossierAlert.textContent = alertLvl;
  }

  const elDossierHeadline = document.getElementById('shield-dossier-headline');
  if (elDossierHeadline) {
    if (sevScore === 2) {
      elDossierHeadline.innerHTML = `<strong>CRITICAL LEGAL BARRIER:</strong> Prohibited or restricted in the European Union under REACH/RoHS/POPs. A mandatory chemical safety warning or circular substitution note is legally required in the Digital Product Passport (DPP).`;
    } else if (alertLvl === 'STRATEGIC') {
      elDossierHeadline.innerHTML = `<strong>HORIZON WATCH WARNING:</strong> Pre-emptive phase-out target under Swedish KemI PRIO. We recommend beginning the search for a greener substitute within the next 18-24 months.`;
    } else if (alertLvl === 'REGIONAL') {
      elDossierHeadline.innerHTML = `<strong>REGIONAL EXPORT REQUIREMENT:</strong> Specific Proposition 65 warning labels required for California and North American market access.`;
    } else {
      elDossierHeadline.innerHTML = `<strong>NOMINAL STATUS:</strong> Clean substance profile. Satisfies baseline EU, Swedish, and US chemical restriction criteria.`;
    }
  }

  // Tier 1 Details (EU Compliance Gate)
  const eu = profile.eu_compliance || {};
  const isTier1Action = eu.status === 'Action Required' || sevScore === 2;
  const tier1Card = document.getElementById('card-tier-1');
  if (tier1Card) {
    tier1Card.className = `shield-tier-card ${isTier1Action ? 'tier-legal' : 'tier-safe'}`;
  }
  const tier1Pill = document.getElementById('tier-1-status-pill');
  if (tier1Pill) {
    tier1Pill.textContent = isTier1Action ? 'ACTION REQUIRED' : 'COMPLIANT';
    tier1Pill.className = `tag-pill ${isTier1Action ? 'tag-svhc' : 'tag-default'}`;
  }
  const tier1Details = document.getElementById('tier-1-details');
  if (tier1Details) {
    tier1Details.innerHTML = `
      <div><strong>Status:</strong> ${eu.status || (isTier1Action ? 'Action Required' : 'Compliant')}</div>
      <div><strong>ESPR Hazard Level:</strong> ${eu.espr_hazard_level || (isTier1Action ? 'High' : 'Medium / Low')}</div>
      <div><strong>Legal Basis:</strong> ${eu.legal_basis || 'Standard EU Harmonised Framework'}</div>
      <div><strong>Flags:</strong> SVHC Candidate: ${eu.is_svhc ? 'YES' : 'No'} | RoHS Restricted: ${eu.is_rohs ? 'YES' : 'No'} | Annex XIV: ${eu.is_annex_xiv ? 'YES' : 'No'} | POPs: ${eu.is_pop ? 'YES' : 'No'}</div>
    `;
  }
  const tier1ActionBox = document.getElementById('tier-1-action-box');
  if (tier1ActionBox) {
    tier1ActionBox.className = `shield-tier-action-box ${isTier1Action ? 'action-legal' : 'action-safe'}`;
  }
  const tier1ActionText = document.getElementById('tier-1-action-text');
  if (tier1ActionText) {
    tier1ActionText.textContent = eu.dpp_action || (isTier1Action ? 'Mandatory chemical safety warning and circular substitution declaration required in Digital Product Passport (DPP).' : 'Pass. No mandatory legal restriction triggered under EU Compliance Gate.');
  }

  // Tier 2 Details (Sweden KemI PRIO Horizon Watch)
  const se = profile.se_strategic_warning || {};
  const isTier2Risk = !!se.is_pri_risk;
  const tier2Card = document.getElementById('card-tier-2');
  if (tier2Card) {
    tier2Card.className = `shield-tier-card ${isTier2Risk ? 'tier-strategic' : 'tier-safe'}`;
  }
  const tier2Pill = document.getElementById('tier-2-status-pill');
  if (tier2Pill) {
    tier2Pill.textContent = isTier2Risk ? (se.risk_type || 'Pre-emptive Phase-out') : 'CLEAR / LOW RISK';
    tier2Pill.className = `tag-pill ${isTier2Risk ? 'tag-prio' : 'tag-default'}`;
  }
  const tier2Details = document.getElementById('tier-2-details');
  if (tier2Details) {
    tier2Details.innerHTML = `
      <div><strong>Priority Level:</strong> ${se.priority_level || 'None'}</div>
      <div><strong>Risk Category:</strong> ${se.risk_type || 'Standard Monitoring'}</div>
      <div><strong>Criteria Triggered:</strong> ${(se.hazard_criteria || []).join(', ') || 'Standard monitoring criteria'}</div>
    `;
  }
  const tier2ActionBox = document.getElementById('tier-2-action-box');
  if (tier2ActionBox) {
    tier2ActionBox.className = `shield-tier-action-box ${isTier2Risk ? 'action-strategic' : 'action-safe'}`;
  }
  const tier2ActionText = document.getElementById('tier-2-action-text');
  if (tier2ActionText) {
    tier2ActionText.textContent = se.action_advice || 'Clear. No KemI PRIO pre-emptive phase-out horizon warnings flagged.';
  }

  // Tier 3 Details (USA Prop 65 Export Expansion)
  const us = profile.us_market_readiness || {};
  const isTier3Warn = !!(us.label_required || us.is_prop65);
  const tier3Card = document.getElementById('card-tier-3');
  if (tier3Card) {
    tier3Card.className = `shield-tier-card ${isTier3Warn ? 'tier-regional' : 'tier-safe'}`;
  }
  const tier3Pill = document.getElementById('tier-3-status-pill');
  if (tier3Pill) {
    tier3Pill.textContent = isTier3Warn ? 'WARNING REQUIRED' : 'EXPORT READY';
    tier3Pill.className = `tag-pill ${isTier3Warn ? 'tag-prio' : 'tag-default'}`;
  }
  const tier3Details = document.getElementById('tier-3-details');
  if (tier3Details) {
    tier3Details.innerHTML = `
      <div><strong>Proposition 65 Listed:</strong> ${us.is_prop65 ? 'YES (Triggered)' : 'No'}</div>
      <div><strong>TSCA Inventory:</strong> ${us.is_tsca_listed ? 'Listed (Active)' : 'Standard TSCA Status'}</div>
      <div><strong>Mandatory Warning Statement:</strong> ${us.warning_statement || 'None required for general distribution.'}</div>
    `;
  }
  const tier3ActionBox = document.getElementById('tier-3-action-box');
  if (tier3ActionBox) {
    tier3ActionBox.className = `shield-tier-action-box ${isTier3Warn ? 'action-regional' : 'action-safe'}`;
  }
  const tier3ActionText = document.getElementById('tier-3-action-text');
  if (tier3ActionText) {
    tier3ActionText.textContent = us.action_advice || 'Clean for North American export.';
  }

  // Tab 3: GHS & Hazards
  const sig = substance.ghs_classification?.signal_word || 'None';
  document.getElementById('dossier-signal-badge').textContent = sig.toUpperCase();
  document.getElementById('dossier-signal-badge').className = `tag-pill ${sig === 'Danger' ? 'tag-svhc' : (sig === 'Warning' ? 'tag-prio' : 'tag-default')}`;

  const pictosBox = document.getElementById('dossier-ghs-pictos');
  pictosBox.innerHTML = '';
  (substance.ghs_classification?.pictograms || []).forEach(p => {
    const card = document.createElement('div');
    card.className = 'ghs-picto-card';
    card.innerHTML = `
      <img class="ghs-img" src="${p.svg_url || 'https://pubchem.ncbi.nlm.nih.gov/images/ghs/' + p.code + '.svg'}" alt="${p.name}">
      <div>
        <div style="font-family: var(--font-mono); font-size: 11px; font-weight: 700; color: #fff;">${p.code}</div>
        <div style="font-size: 11px; color: var(--text-muted);">${p.name}</div>
      </div>
    `;
    pictosBox.appendChild(card);
  });

  const hazardTbody = document.getElementById('ghs-hazard-tbody');
  hazardTbody.innerHTML = '';
  (substance.ghs_classification?.hazard_statements || []).forEach(h => {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="font-family: var(--font-mono); font-weight: 700; color: var(--tron-crimson);">${h.code}</td>
      <td>${h.text}</td>
      <td style="color: var(--text-secondary);">${h.hazard_class || 'Standard Hazard'}</td>
    `;
    hazardTbody.appendChild(row);
  });

  const precautionsBox = document.getElementById('dossier-precautions');
  precautionsBox.innerHTML = '';
  (substance.ghs_classification?.precautionary_statements || []).forEach(p => {
    precautionsBox.innerHTML += `<div><span style="color: var(--tron-cyan);">${p.code}:</span> ${p.text}</div>`;
  });

  // Tab 4: Toxicology
  const tox = substance.toxicology || {};
  document.getElementById('tox-acute').innerHTML = `Oral: ${tox.acute_toxicity?.oral_ld50 || 'N/A'}<br>Dermal: ${tox.acute_toxicity?.dermal_ld50 || 'N/A'}<br>Inhalation: ${tox.acute_toxicity?.inhalation_lc50 || 'N/A'}`;
  document.getElementById('tox-carc').innerHTML = `IARC Group: <strong>${tox.carcinogenicity?.iarc_group || 'Not classified'}</strong><br>NTP Status: ${tox.carcinogenicity?.ntp_status || 'N/A'}<br>EPA Class: ${tox.carcinogenicity?.epa_class || 'N/A'}`;
  document.getElementById('tox-muta').textContent = tox.mutagenicity?.details || (tox.mutagenicity?.is_mutagenic ? 'Mutagenic' : 'Negative in standard assays');
  document.getElementById('tox-repro').textContent = tox.reproductive_toxicity?.details || (tox.reproductive_toxicity?.is_toxic ? 'Reproductive Toxicant' : 'None reported');
  document.getElementById('tox-ed').innerHTML = `Disruptor: <strong>${tox.endocrine_disruption?.is_disruptor ? 'YES' : 'NO'}</strong><br>Mechanism: ${tox.endocrine_disruption?.mechanism || 'None'}<br>Receptor Targets: ${(tox.endocrine_disruption?.receptor_targets || []).join(', ') || 'None'}`;
  document.getElementById('tox-neuro').textContent = tox.neurotoxicity?.symptoms || (tox.neurotoxicity?.is_neurotoxic ? 'Known neurotoxicant' : 'No primary neurotoxic effects');
  document.getElementById('tox-oel').innerHTML = `OSHA PEL: ${tox.occupational_exposure_limits?.osha_pel || 'N/A'}<br>ACGIH TLV: ${tox.occupational_exposure_limits?.acgih_tlv || 'N/A'}<br>NIOSH REL: ${tox.occupational_exposure_limits?.niosh_rel || 'N/A'}<br>EU OEL: ${tox.occupational_exposure_limits?.eu_oel || 'N/A'}`;

  // Tab 5: Ecotox
  const eco = substance.ecotoxicology || {};
  document.getElementById('ecotox-aquatic').innerHTML = `Fish 96h LC50: ${eco.aquatic_toxicity?.fish_96h_lc50 || 'N/A'}<br>Daphnia 48h EC50: ${eco.aquatic_toxicity?.daphnia_48h_ec50 || 'N/A'}<br>Algae 72h EC50: ${eco.aquatic_toxicity?.algae_72h_ec50 || 'N/A'}`;
  document.getElementById('ecotox-bcf').innerHTML = `BCF: ${eco.bioaccumulation?.bcf || 'N/A'}<br>log Kow: ${eco.bioaccumulation?.log_kow !== undefined ? eco.bioaccumulation.log_kow : 'N/A'}`;
  document.getElementById('ecotox-persistence').textContent = eco.persistence?.is_persistent ? `Persistent (Soil half-life: ${eco.persistence?.soil_half_life_days || '>180'} days)` : 'Readily biodegradable in environment';
  document.getElementById('ecotox-mobility').textContent = eco.mobility?.koc || (eco.mobility?.is_mobile ? 'High mobility in groundwater aquifers' : 'Strong adsorption to sediments');
  document.getElementById('ecotox-pbt').innerHTML = `PBT: <strong>${eco.pbt_classification?.is_pbt ? 'YES' : 'NO'}</strong> | vPvB: <strong>${eco.pbt_classification?.is_vpvb ? 'YES' : 'NO'}</strong> | PMT: <strong>${eco.pbt_classification?.is_pmt ? 'YES' : 'NO'}</strong>`;

  // Tab 6: Safety & Handling
  const safety = substance.safety_and_handling || {};
  document.getElementById('safety-firstaid').innerHTML = `Eyes: ${safety.first_aid?.eyes || 'Rinse with water'}<br>Skin: ${safety.first_aid?.skin || 'Wash with soap'}<br>Inhalation: ${safety.first_aid?.inhalation || 'Move to fresh air'}<br>Ingestion: ${safety.first_aid?.ingestion || 'Seek medical attention'}`;
  document.getElementById('safety-ppe').innerHTML = `Respiratory: ${safety.personal_protective_equipment?.respiratory || 'Standard particulate/vapor mask'}<br>Hands: ${safety.personal_protective_equipment?.hands || 'Chemical gloves'}<br>Eyes: ${safety.personal_protective_equipment?.eyes || 'Safety goggles'}`;
  document.getElementById('safety-fire').innerHTML = `Flash Point: ${safety.fire_explosion?.flash_point || 'N/A'}<br>Media: ${safety.fire_explosion?.firefighting_media || 'Water spray, dry chemical'}`;
  document.getElementById('safety-spill').textContent = safety.spill_handling?.containment || 'Absorb with inert material and place in hazardous container.';
  document.getElementById('safety-storage').textContent = safety.storage_conditions || 'Store in sealed container in well-ventilated location.';

  // Tab 7: Substitution
  const subst = substance.substitution || {};
  document.getElementById('subst-driver').textContent = subst.hazard_driver || substance.prio_status?.criteria_triggered?.join(', ') || 'Hazardous properties';
  const altList = document.getElementById('subst-alternatives-list');
  altList.innerHTML = '';
  (subst.safer_alternatives || []).forEach(alt => {
    altList.innerHTML += `
      <div style="background: rgba(16, 185, 129, 0.08); border: 1px solid var(--tron-green); padding: 12px; border-radius: var(--radius-sm);">
        <div style="font-family: var(--font-mono); font-size: 12px; font-weight: 700; color: var(--tron-green);">${alt.chemical_class}</div>
        <div style="font-size: 12px; color: #fff; margin: 4px 0;">Examples: ${(alt.examples || []).join(', ')}</div>
        <div style="font-size: 11px; color: var(--text-secondary);">${alt.benefit}</div>
      </div>
    `;
  });

  // Tab 8: Provenance
  const provTbody = document.getElementById('provenance-tbody');
  const prov = substance.sources_provenance || {};
  provTbody.innerHTML = `
    <tr>
      <td><strong>ECHA CHEM (REACH/CLP)</strong></td>
      <td>European Union</td>
      <td><span class="tag-pill ${prov.echa_chem?.linked ? 'tag-rohs' : 'tag-default'}">${prov.echa_chem?.linked ? 'VERIFIED' : 'NOT LINKED'}</span></td>
      <td>${prov.echa_chem?.record_url ? '<a href="' + prov.echa_chem.record_url + '" target="_blank" style="color: var(--tron-cyan);">chem.echa.europa.eu &rarr;</a>' : 'ECHA Reference Portal'}</td>
    </tr>
    <tr>
      <td><strong>KemI PRIO Database</strong></td>
      <td>Sweden</td>
      <td><span class="tag-pill ${prov.kemi_prio?.linked ? 'tag-prio' : 'tag-default'}">${prov.kemi_prio?.linked ? 'CLASSIFIED (' + (prov.kemi_prio.criteria_match || 'PRIO') + ')' : 'NOT CLASSIFIED'}</span></td>
      <td><a href="https://www.kemi.se/prio-start" target="_blank" style="color: var(--tron-cyan);">kemi.se/prio &rarr;</a></td>
    </tr>
    <tr>
      <td><strong>Hazardous Substances Data Bank (HSDB)</strong></td>
      <td>NIH / PubChem</td>
      <td><span class="tag-pill ${prov.hsdb_pubchem?.linked ? 'tag-svhc' : 'tag-default'}">${prov.hsdb_pubchem?.linked ? 'PEER-REVIEWED RECORD' : 'NOT LINKED'}</span></td>
      <td>${substance.identifiers.pubchem_cid ? '<a href="https://pubchem.ncbi.nlm.nih.gov/compound/' + substance.identifiers.pubchem_cid + '" target="_blank" style="color: var(--tron-cyan);">PubChem CID ' + substance.identifiers.pubchem_cid + ' &rarr;</a>' : 'PubChem HSDB'}</td>
    </tr>
    <tr>
      <td><strong>EPA CompTox Dashboard</strong></td>
      <td>US EPA</td>
      <td><span class="tag-pill ${prov.epa_comptox?.linked ? 'tag-rohs' : 'tag-default'}">${prov.epa_comptox?.linked ? 'DTXSID RESOLVED' : 'INDEXED'}</span></td>
      <td>${substance.identifiers.dtxsid ? '<a href="https://comptox.epa.gov/dashboard/chemical/details/' + substance.identifiers.dtxsid + '" target="_blank" style="color: var(--tron-cyan);">' + substance.identifiers.dtxsid + ' &rarr;</a>' : 'CompTox Chemicals'}</td>
    </tr>
    <tr>
      <td><strong>EPA ECOTOX Knowledgebase</strong></td>
      <td>US EPA</td>
      <td><span class="tag-pill ${prov.epa_ecotox?.linked ? 'tag-rohs' : 'tag-default'}">${prov.epa_ecotox?.linked ? 'ECOTOX BENCHMARKED' : 'AVAILABLE'}</span></td>
      <td><a href="https://cfpub.epa.gov/ecotox/" target="_blank" style="color: var(--tron-cyan);">EPA ECOTOX Portal &rarr;</a></td>
    </tr>
    <tr>
      <td><strong>ISTAS RISCTOX Database</strong></td>
      <td>International / CCOO</td>
      <td><span class="tag-pill ${prov.risctox_istas?.linked ? 'tag-prio' : 'tag-default'}">${prov.risctox_istas?.linked ? 'RISK PROFILED' : 'NOT LINKED'}</span></td>
      <td><a href="https://risctox.istas.net/" target="_blank" style="color: var(--tron-cyan);">risctox.istas.net &rarr;</a></td>
    </tr>
  `;

  // Tab 8: CIRPASS-2 DPP
  const cirpass = substance.cirpass_dpp || {};
  document.getElementById('cirpass-espr-cat').textContent = cirpass.espr_category || 'CLP_HARMONISED_HAZARD';
  document.getElementById('cirpass-legal-basis').textContent = cirpass.legal_basis || 'ESPR Article 2(28)';
  document.getElementById('cirpass-threshold').textContent = cirpass.reporting_threshold || '0.1% w/w (REACH Art 33 / ESPR Art 7)';
  document.getElementById('cirpass-locations').textContent = (cirpass.typical_product_locations || []).join(', ') || 'Functional components';
  document.getElementById('cirpass-recycling').textContent = cirpass.recycling_impact || 'NEUTRAL';
  document.getElementById('cirpass-dismantling').innerHTML = `<strong>Required:</strong> ${cirpass.dismantling_required ? 'YES' : 'NO'}<br>${cirpass.dismantling_instructions || 'Standard WEEE disposal'}`;
  document.getElementById('cirpass-scip').textContent = cirpass.scip_candidate ? 'YES (Notification required in SCIP database if >0.1% w/w)' : 'NO';

  const jsonldStr = JSON.stringify(cirpass.cirpass_jsonld_fragment || {}, null, 2);
  // Wire Dossier Add to Builder button
  const dossierAddBtn = document.getElementById('btn-dossier-add-builder');
  if (dossierAddBtn) {
    const isSel = isBuilderSelected(substance.identifiers.cas_number);
    dossierAddBtn.textContent = isSel ? '✓ ADDED TO DPP BUILDER' : '+ ADD TO DPP BUILDER';
    dossierAddBtn.className = `btn-add-builder ${isSel ? 'added' : ''}`;
    dossierAddBtn.onclick = (e) => {
      toggleBuilderSubstance(substance.identifiers.cas_number, e);
      const nowSel = isBuilderSelected(substance.identifiers.cas_number);
      dossierAddBtn.textContent = nowSel ? '✓ ADDED TO DPP BUILDER' : '+ ADD TO DPP BUILDER';
      dossierAddBtn.className = `btn-add-builder ${nowSel ? 'added' : ''}`;
    };
  }

  // Tab 9: DPP Products Reverse Lookup
  loadSubstanceProducts(substance.identifiers.cas_number);

  // Open modal
  document.getElementById('modal-dossier').classList.add('active');
};

// Flip between substances in the active catalog while keeping the current section active
window.flipDossier = function(direction) {
  if (!currentSubstances || currentSubstances.length === 0) return;
  if (!activeSubstance) {
    openDossier(currentSubstances[0].identifiers.cas_number, false);
    return;
  }
  const currentIndex = currentSubstances.findIndex(s => s.identifiers.cas_number === activeSubstance.identifiers.cas_number);
  const total = currentSubstances.length;
  let nextIndex = (currentIndex + direction) % total;
  if (nextIndex < 0) nextIndex += total;

  const nextSubstance = currentSubstances[nextIndex];
  if (nextSubstance) {
    openDossier(nextSubstance.identifiers.cas_number, true);
  }
};

// Keyboard navigation: ArrowLeft / ArrowRight to flip cards, Escape to close
window.addEventListener('keydown', (e) => {
  const dossierModal = document.getElementById('modal-dossier');
  if (!dossierModal || !dossierModal.classList.contains('active')) return;

  // Don't intercept if an input or textarea is currently focused
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    flipDossier(-1);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    flipDossier(1);
  } else if (e.key === 'Escape') {
    dossierModal.classList.remove('active');
  }
});

// Execute BOM Compliance Audit
async function executeComplianceAudit() {
  const input = document.getElementById('compliance-input').value;
  const casList = input.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);

  if (casList.length === 0) {
    alert('Please enter at least one CAS Registry Number.');
    return;
  }

  const container = document.getElementById('compliance-results-container');
  const summaryCard = document.getElementById('compliance-summary-card');
  const tbody = document.getElementById('compliance-tbody');

  summaryCard.innerHTML = '<div style="color: var(--tron-cyan);">RUNNING CROSS-DATABASE REGULATORY AUDIT...</div>';
  container.style.display = 'block';

  try {
    const res = await fetch('/api/substances/check-compliance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ substances: casList })
    });
    const data = await res.json();

    if (!data.success) {
      summaryCard.innerHTML = `<div style="color: var(--tron-crimson);">AUDIT FAILED: ${data.error}</div>`;
      return;
    }

    const s = data.summary;
    const shield = s.soc_shield || {};
    const risk = data.multi_regional_risk || {};
    const sev = shield.overall_severity !== undefined ? shield.overall_severity : (s.overall_status === 'COMPLIANT' ? 0 : 2);
    
    let summaryBg = 'rgba(16, 185, 129, 0.15)';
    let summaryBorder = 'var(--tron-green)';
    let statusColor = 'var(--tron-green)';
    if (sev === 2) {
      summaryBg = 'rgba(255, 0, 85, 0.15)';
      summaryBorder = 'var(--tron-crimson)';
      statusColor = 'var(--tron-crimson)';
    } else if (sev === 1) {
      summaryBg = 'rgba(245, 158, 11, 0.15)';
      summaryBorder = 'var(--tron-amber)';
      statusColor = 'var(--tron-amber)';
    }

    summaryCard.style.background = summaryBg;
    summaryCard.style.border = `1px solid ${summaryBorder}`;
    summaryCard.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
        <div style="font-weight: 700; font-size: 15px; color: ${statusColor};">
          ${shield.verdict_headline || ('OVERALL AUDIT STATUS: ' + s.overall_status)}
        </div>
        <div style="display: flex; gap: 6px;">
          <span class="severity-pill-badge sev-${sev === 1 ? (shield.overall_alert_level === 'STRATEGIC' ? '1-strat' : '1-reg') : sev}">
            SEVERITY ${sev}: ${shield.overall_alert_level || s.overall_status}
          </span>
        </div>
      </div>
      <div style="margin-top: 6px; color: #fff; font-size: 12px;">
        Queried: <strong>${s.total_queried}</strong> | Compliant: <strong>${s.compliant_count}</strong> | Restricted / Prohibited: <strong>${s.restricted_count}</strong> | Unknown: <strong>${s.unknown_count}</strong>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; margin-top: 10px;">
        <div style="background: rgba(0,0,0,0.3); padding: 8px 10px; border-radius: 6px; border-left: 3px solid ${shield.has_legal_violations ? 'var(--tron-crimson)' : 'var(--tron-green)'};">
          <div style="font-size: 10px; color: var(--text-muted); font-family: var(--font-mono);">🇪🇺 TIER 1: EU LEGAL GATE</div>
          <div style="font-size: 12px; font-weight: 700; color: ${shield.has_legal_violations ? 'var(--tron-crimson)' : 'var(--tron-green)'};">
            ${shield.has_legal_violations ? 'LEGAL ACTION REQUIRED' : 'PASSED (CLEAN)'}
          </div>
        </div>
        <div style="background: rgba(0,0,0,0.3); padding: 8px 10px; border-radius: 6px; border-left: 3px solid ${shield.has_strategic_warnings ? 'var(--tron-amber)' : 'var(--tron-green)'};">
          <div style="font-size: 10px; color: var(--text-muted); font-family: var(--font-mono);">🇸🇪 TIER 2: SE HORIZON WATCH</div>
          <div style="font-size: 12px; font-weight: 700; color: ${shield.has_strategic_warnings ? 'var(--tron-amber)' : 'var(--tron-green)'};">
            ${shield.has_strategic_warnings ? 'STRATEGIC PHASE-OUT TARGET' : 'PASSED (CLEAN)'}
          </div>
        </div>
        <div style="background: rgba(0,0,0,0.3); padding: 8px 10px; border-radius: 6px; border-left: 3px solid ${shield.has_regional_disclosures ? 'var(--tron-purple)' : 'var(--tron-green)'};">
          <div style="font-size: 10px; color: var(--text-muted); font-family: var(--font-mono);">🇺🇸 TIER 3: USA PROP 65</div>
          <div style="font-size: 12px; font-weight: 700; color: ${shield.has_regional_disclosures ? 'var(--tron-purple)' : 'var(--tron-green)'};">
            ${shield.has_regional_disclosures ? 'WARNING LABEL REQUIRED' : 'EXPORT READY'}
          </div>
        </div>
      </div>
      <div style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed rgba(255,255,255,0.15); font-size: 11px; color: #a7f3d0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
        <span>🛡️ <strong>AUDIT POINT-IN-TIME:</strong> Database Snapshot ${data.provenance?.database_version || 'v2026.12-official'} (Acquired: ${(data.provenance?.last_aggregated_at || '2026-12-07').slice(0, 10)})</span>
        <span style="color: var(--text-muted); font-size: 10px;">CIRPASS-2 / ESPR Audit Defensibility Verified</span>
      </div>
    `;

    tbody.innerHTML = '';
    data.results.forEach(r => {
      const row = document.createElement('tr');
      const rp = r.risk_profile || {};
      const sevScore = r.severity_score !== undefined ? r.severity_score : (rp.severity_score || 0);
      const alertLvl = r.alert_level || rp.alert_level || 'NOMINAL';

      const isEuViol = rp.eu_compliance?.status === 'Action Required' || r.flags?.echa_svhc || r.flags?.rohs;
      const isPrioRisk = rp.se_strategic_warning?.is_pri_risk || r.flags?.prio_level === 'Phase-out';
      const isProp65 = rp.us_market_readiness?.label_required || r.flags?.prop65;

      let actionDesc = 'Compliant. Standard supply chain records.';
      if (sevScore === 2) {
        actionDesc = '<span style="color: var(--tron-crimson); font-weight: 700;">EU Prohibited: DPP Warning or Immediate Substitution Required</span>';
      } else if (alertLvl === 'STRATEGIC') {
        actionDesc = '<span style="color: var(--tron-amber); font-weight: 700;">KemI PRIO: Begin 18-24 mo substitute search</span>';
      } else if (alertLvl === 'REGIONAL') {
        actionDesc = '<span style="color: var(--tron-purple); font-weight: 700;">Prop 65: Mandatory California warning label</span>';
      }

      row.innerHTML = `
        <td style="font-family: var(--font-mono); font-weight: 700; color: var(--tron-cyan);">${r.cas_number}</td>
        <td><strong>${r.preferred_name || 'Substance Not Cached'}</strong></td>
        <td>
          <span class="severity-pill-badge sev-${sevScore === 1 ? (alertLvl === 'STRATEGIC' ? '1-strat' : '1-reg') : sevScore}">
            SEV ${sevScore}: ${alertLvl}
          </span>
        </td>
        <td>
          <span class="region-tag ${isEuViol ? 'flagged-eu' : ''}">
            ${isEuViol ? (r.flags?.rohs ? 'RoHS BAN' : 'REACH SVHC') : 'Pass'}
          </span>
        </td>
        <td>
          <span class="region-tag ${isPrioRisk ? 'flagged-se' : ''}">
            ${isPrioRisk ? (r.flags?.prio_level || 'Phase-out') : 'Clear'}
          </span>
        </td>
        <td>
          <span class="region-tag ${isProp65 ? 'flagged-us' : ''}">
            ${isProp65 ? 'Warning Label' : 'Clear'}
          </span>
        </td>
        <td>
          ${!r.found 
            ? `<button class="tron-btn" style="padding: 3px 8px; font-size: 10px;" onclick="enrichFromAudit('${r.cas_number}')">Enrich Live</button>` 
            : actionDesc}
        </td>
      `;
      tbody.appendChild(row);
    });

  } catch (err) {
    summaryCard.innerHTML = `<div style="color: var(--tron-crimson);">ERROR EXECUTING AUDIT: ${err.message}</div>`;
  }
}

// Enrich from compliance table button
window.enrichFromAudit = function(cas) {
  document.getElementById('modal-compliance').classList.remove('active');
  document.getElementById('modal-enrich').classList.add('active');
  document.getElementById('enrich-input').value = cas;
  executeLiveEnrichment();
};

// Execute on-the-fly chemical ingestion
async function executeLiveEnrichment() {
  const input = document.getElementById('enrich-input').value.trim();
  if (!input) {
    alert('Please enter a CAS number or chemical name.');
    return;
  }

  const statusCard = document.getElementById('enrich-status-card');
  const statusText = document.getElementById('enrich-status-text');
  statusCard.style.display = 'block';
  statusText.innerHTML = `
    <span style="color: var(--tron-cyan);">[1/4]</span> Querying PubChem PUG-REST for "${input}"...<br>
    <span style="color: var(--text-muted);">[2/4] Resolving GHS, InChIKey, and EPA DTXSID...</span><br>
    <span style="color: var(--text-muted);">[3/4] Parsing HSDB clinical toxicology &amp; safety...</span><br>
    <span style="color: var(--text-muted);">[4/4] Computing Swedish KemI PRIO hazard criteria...</span>
  `;

  try {
    const res = await fetch('/api/substances/enrich', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: input })
    });
    const data = await res.json();

    if (!data.success) {
      statusText.innerHTML = `<span style="color: var(--tron-crimson);">FAILED: ${data.error}</span>`;
      return;
    }

    statusText.innerHTML = `
      <span style="color: var(--tron-green);">✔ COMPLETED:</span> Successfully harmonized <strong>${data.data.identifiers.preferred_name}</strong> (CAS ${data.data.identifiers.cas_number})!<br>
      <span style="color: var(--tron-cyan);">PRIO Status:</span> ${data.data.prio_status.priority_level} | <span style="color: var(--tron-cyan);">SVHC:</span> ${data.data.regulatory_status.echa_svhc.is_listed ? 'Yes' : 'No'}
    `;

    // Refresh stats & grid
    await loadStats();
    await loadSubstances();

    setTimeout(() => {
      document.getElementById('modal-enrich').classList.remove('active');
      openDossier(data.data.identifiers.cas_number);
    }, 1200);

  } catch (err) {
    statusText.innerHTML = `<span style="color: var(--tron-crimson);">NETWORK ERROR: ${err.message}</span>`;
  }
}

// =========================================================================
// DPP BUILDER & BI-DIRECTIONAL PRODUCT LINKING LOGIC
// =========================================================================

function isBuilderSelected(cas) {
  return builderSelectedSocs.some(s => s.identifiers.cas_number === cas);
}

window.toggleBuilderSubstance = function(cas, event) {
  if (event) event.stopPropagation();

  const substance = currentSubstances.find(s => s.identifiers.cas_number === cas) || (activeSubstance?.identifiers.cas_number === cas ? activeSubstance : null);
  if (!substance) return;

  const existingIdx = builderSelectedSocs.findIndex(s => s.identifiers.cas_number === cas);
  if (existingIdx >= 0) {
    builderSelectedSocs.splice(existingIdx, 1);
  } else {
    builderSelectedSocs.push(substance);
  }

  updateBuilderTray();

  // Re-render substance card buttons if visible
  document.querySelectorAll('.btn-add-builder').forEach(btn => {
    if (btn.id === 'btn-dossier-add-builder') {
      const isSel = isBuilderSelected(substance.identifiers.cas_number);
      btn.textContent = isSel ? '✓ ADDED TO DPP BUILDER' : '+ ADD TO DPP BUILDER';
      btn.className = `btn-add-builder ${isSel ? 'added' : ''}`;
    }
  });

  // Re-render grid button states
  const cards = document.querySelectorAll('.substance-card');
  cards.forEach(card => {
    const casBadge = card.querySelector('.cas-badge');
    if (casBadge && casBadge.textContent.includes(cas)) {
      const btn = card.querySelector('.btn-add-builder');
      if (btn) {
        const isSel = isBuilderSelected(cas);
        btn.textContent = isSel ? '✓ ADDED' : '+ ADD TO DPP';
        btn.className = `btn-add-builder ${isSel ? 'added' : ''}`;
      }
    }
  });
};

function updateBuilderTray() {
  const tray = document.getElementById('dpp-builder-tray');
  const countSpan = document.getElementById('tray-count');
  countSpan.textContent = builderSelectedSocs.length;

  if (builderSelectedSocs.length > 0) {
    tray.style.display = 'block';
  } else {
    tray.style.display = 'none';
  }
}

function clearBuilder() {
  builderSelectedSocs = [];
  updateBuilderTray();
  loadSubstances();
}

function openBuilderModal() {
  if (builderSelectedSocs.length === 0 && currentSubstances.length > 0) {
    if (activeSubstance) {
      builderSelectedSocs.push(activeSubstance);
    } else {
      builderSelectedSocs.push(currentSubstances[0]);
    }
    updateBuilderTray();
  }

  const container = document.getElementById('builder-items-container');
  container.innerHTML = '';
  document.getElementById('builder-result-box').style.display = 'none';

  builderSelectedSocs.forEach((sub, idx) => {
    const row = document.createElement('div');
    row.className = 'builder-item-row';
    const cirpass = sub.cirpass_dpp || {};
    const defaultLocation = (cirpass.typical_product_locations || [])[0] || 'Component / Polymer';

    row.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
        <div style="font-family: var(--font-mono); font-size: 12px; color: var(--tron-cyan);">
          <strong>${idx + 1}. ${sub.identifiers.preferred_name}</strong> (CAS ${sub.identifiers.cas_number})
        </div>
        <button class="tron-btn" style="padding: 2px 8px; font-size: 10px; color: var(--tron-crimson); border-color: var(--tron-crimson);" onclick="removeBuilderItem('${sub.identifiers.cas_number}')">
          &times; REMOVE
        </button>
      </div>

      <div style="display: grid; grid-template-columns: 2fr 1fr 1fr 1.5fr; gap: 10px;">
        <div>
          <label style="display: block; font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); margin-bottom: 2px;">COMPONENT LOCATION</label>
          <input type="text" class="search-input builder-comp-name" style="width: 100%; font-size: 12px;" value="${defaultLocation}">
        </div>
        <div>
          <label style="display: block; font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); margin-bottom: 2px;">MATERIAL CARRIER</label>
          <input type="text" class="search-input builder-mat-type" style="width: 100%; font-size: 12px;" value="Polymer / Alloy">
        </div>
        <div>
          <label style="display: block; font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); margin-bottom: 2px;">CONCENTRATION (% w/w)</label>
          <input type="number" step="0.001" class="search-input builder-conc" style="width: 100%; font-size: 12px; color: var(--tron-amber);" value="0.15">
        </div>
        <div>
          <label style="display: block; font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); margin-bottom: 2px;">DETECTION EVIDENCE</label>
          <select class="search-input builder-detect" style="width: 100%; background: #000; font-size: 12px;">
            <option value="GC-MS Lab Analysis">GC-MS Lab Analysis</option>
            <option value="XRF Screening Test">XRF Screening Test</option>
            <option value="Supplier Declaration">Supplier Declaration</option>
            <option value="ICP-OES Metal Assay">ICP-OES Metal Assay</option>
          </select>
        </div>
      </div>
      <input type="hidden" class="builder-cas" value="${sub.identifiers.cas_number}">
    `;
    container.appendChild(row);
  });

  document.getElementById('modal-builder').classList.add('active');
}

window.removeBuilderItem = function(cas) {
  builderSelectedSocs = builderSelectedSocs.filter(s => s.identifiers.cas_number !== cas);
  updateBuilderTray();
  if (builderSelectedSocs.length === 0) {
    document.getElementById('modal-builder').classList.remove('active');
  } else {
    openBuilderModal();
  }
};

async function submitBuilderInjection() {
  const prodUri = document.getElementById('builder-prod-uri').value.trim();
  const prodName = document.getElementById('builder-prod-name').value.trim();
  const gtin = document.getElementById('builder-prod-gtin').value.trim();
  const brand = document.getElementById('builder-prod-brand').value.trim();
  const category = document.getElementById('builder-prod-category').value;

  if (!prodUri || !prodName) {
    alert('Please provide both Target DPP Product URI and Product Name.');
    return;
  }

  const rows = document.querySelectorAll('.builder-item-row');
  const items = [];
  rows.forEach(row => {
    const cas = row.querySelector('.builder-cas').value;
    const compName = row.querySelector('.builder-comp-name').value.trim();
    const matType = row.querySelector('.builder-mat-type').value.trim();
    const conc = parseFloat(row.querySelector('.builder-conc').value) || 0;
    const detect = row.querySelector('.builder-detect').value;

    items.push({
      cas_number: cas,
      component_name: compName || 'Functional Component',
      material_type: matType || 'Polymer Matrix',
      concentration_w_w: conc,
      detection_method: detect
    });
  });

  if (items.length === 0) {
    alert('No substances selected to inject.');
    return;
  }

  const submitBtn = document.getElementById('btn-submit-builder');
  submitBtn.textContent = 'COMPILING CIRPASS-2 PASSPORT...';
  submitBtn.disabled = true;

  try {
    const res = await fetch('/api/products/associate-socs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product_uri: prodUri,
        product_name: prodName,
        gtin: gtin || null,
        brand_name: brand || null,
        product_category: category,
        items
      })
    });

    const data = await res.json();
    submitBtn.textContent = '⚡ INJECT INTO DPP & COMPILE CIRPASS-2 PASSPORT';
    submitBtn.disabled = false;

    if (!data.success) {
      alert('Error injecting substances: ' + data.error);
      return;
    }

    // Display result preview
    document.getElementById('builder-result-box').style.display = 'block';
    document.getElementById('builder-json-preview').textContent = JSON.stringify(data.cirpass_jsonld, null, 2);

    // Refresh products list
    await loadDppProductsFleet();

  } catch (err) {
    submitBtn.textContent = '⚡ INJECT INTO DPP & COMPILE CIRPASS-2 PASSPORT';
    submitBtn.disabled = false;
    alert('Network error: ' + err.message);
  }
}

// =========================================================================
// VIEW SWITCHER & DPP PRODUCTS FLEET
// =========================================================================

window.switchView = function(viewName) {
  currentView = viewName;
  const btnSub = document.getElementById('view-switch-substances');
  const btnProd = document.getElementById('view-switch-products');
  const btnDev = document.getElementById('view-switch-developer');
  const viewSub = document.getElementById('view-substances');
  const viewProd = document.getElementById('view-products');
  const viewDev = document.getElementById('view-developer');

  [btnSub, btnProd, btnDev].forEach(b => b && b.classList.remove('active'));
  [viewSub, viewProd, viewDev].forEach(v => v && (v.style.display = 'none'));

  if (viewName === 'substances') {
    if (btnSub) btnSub.classList.add('active');
    if (viewSub) viewSub.style.display = 'block';
  } else if (viewName === 'products') {
    if (btnProd) btnProd.classList.add('active');
    if (viewProd) viewProd.style.display = 'block';
    loadDppProductsFleet();
  } else if (viewName === 'developer') {
    if (btnDev) btnDev.classList.add('active');
    if (viewDev) viewDev.style.display = 'block';
  }
};

// Developer Console & Snippet Copy Helpers
window.copySnippet = function(elementId, btnElement) {
  const el = document.getElementById(elementId);
  if (!el) return;
  const text = el.textContent.trim();
  navigator.clipboard.writeText(text).then(() => {
    if (btnElement) {
      const originalText = btnElement.textContent;
      btnElement.textContent = 'COPIED! ✓';
      btnElement.style.background = 'var(--tron-green)';
      btnElement.style.color = '#000000';
      setTimeout(() => {
        btnElement.textContent = originalText;
        btnElement.style.background = '';
        btnElement.style.color = '';
      }, 2000);
    }
  }).catch(err => {
    console.error('Failed to copy text:', err);
  });
};

window.populateConsole = function(method, endpoint, body = '') {
  switchView('developer');
  const methodSelect = document.getElementById('console-method');
  const endpointInput = document.getElementById('console-endpoint');
  const bodyTextarea = document.getElementById('console-body');
  const bodyContainer = document.getElementById('console-body-container');

  if (methodSelect) methodSelect.value = method;
  if (endpointInput) endpointInput.value = endpoint;
  if (bodyTextarea) bodyTextarea.value = body;

  if (bodyContainer) {
    bodyContainer.style.display = (method === 'POST' || method === 'PUT') ? 'block' : 'none';
  }

  const consoleBox = document.getElementById('dev-section-console');
  if (consoleBox) {
    consoleBox.scrollIntoView({ behavior: 'smooth' });
  }
};

window.loadConsolePreset = function(presetKey) {
  const bodyContainer = document.getElementById('console-body-container');
  const methodSelect = document.getElementById('console-method');
  const endpointInput = document.getElementById('console-endpoint');
  const bodyTextarea = document.getElementById('console-body');

  switch (presetKey) {
    case 'pfas_search':
      methodSelect.value = 'GET';
      endpointInput.value = '/api/substances?category=PFAS_FOREVER_CHEMICAL&limit=5';
      bodyContainer.style.display = 'none';
      break;
    case 'benzene_lookup':
      methodSelect.value = 'GET';
      endpointInput.value = '/api/substances/71-43-2';
      bodyContainer.style.display = 'none';
      break;
    case 'bom_audit':
      methodSelect.value = 'POST';
      endpointInput.value = '/api/substances/check-compliance';
      bodyContainer.style.display = 'block';
      bodyTextarea.value = JSON.stringify({
        substances: ["71-43-2", "1478-61-1", "7439-92-1", "335-67-1"]
      }, null, 2);
      break;
    case 'products_fleet':
      methodSelect.value = 'GET';
      endpointInput.value = '/api/products';
      bodyContainer.style.display = 'none';
      break;
    case 'ontology':
      methodSelect.value = 'GET';
      endpointInput.value = '/api/ontology';
      bodyContainer.style.display = 'none';
      break;
    case 'mcp_tools':
      methodSelect.value = 'POST';
      endpointInput.value = '/api/mcp';
      bodyContainer.style.display = 'block';
      bodyTextarea.value = JSON.stringify({
        jsonrpc: "2.0",
        method: "tools/list",
        params: {},
        id: 1
      }, null, 2);
      break;
    case 'legal_notice':
      methodSelect.value = 'GET';
      endpointInput.value = '/api/legal';
      bodyContainer.style.display = 'none';
      break;
  }
};

window.executeConsoleRequest = async function() {
  const method = document.getElementById('console-method').value;
  const endpoint = document.getElementById('console-endpoint').value.trim();
  const bodyText = document.getElementById('console-body').value.trim();
  const outputPre = document.getElementById('console-output');
  const statusBadge = document.getElementById('console-status-badge');
  const timingBadge = document.getElementById('console-timing-badge');
  const sendBtn = document.getElementById('btn-console-send');

  if (!endpoint) return;

  sendBtn.disabled = true;
  sendBtn.innerHTML = '<span>⚡</span> SENDING...';
  statusBadge.className = 'badge-status';
  statusBadge.textContent = 'FETCHING...';
  outputPre.textContent = '// Dispatching request to ' + endpoint + '...';

  const startTime = performance.now();

  try {
    const options = {
      method,
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'whattio-soc-dev-console/1.0'
      }
    };

    if (method === 'POST' || method === 'PUT') {
      options.headers['Content-Type'] = 'application/json';
      if (bodyText) {
        options.body = bodyText;
      }
    }

    const res = await fetch(endpoint, options);
    const duration = Math.round(performance.now() - startTime);
    timingBadge.textContent = `${duration} ms`;

    statusBadge.textContent = `${res.status} ${res.statusText || (res.ok ? 'OK' : 'ERROR')}`;
    statusBadge.className = `badge-status ${res.ok ? 'success' : 'error'}`;

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = await res.json();
      outputPre.textContent = JSON.stringify(json, null, 2);
    } else {
      const text = await res.text();
      outputPre.textContent = text;
    }
  } catch (err) {
    const duration = Math.round(performance.now() - startTime);
    timingBadge.textContent = `${duration} ms`;
    statusBadge.textContent = 'NETWORK ERROR';
    statusBadge.className = 'badge-status error';
    outputPre.textContent = '// Network or CORS error:\n' + err.message;
  } finally {
    sendBtn.disabled = false;
    sendBtn.innerHTML = '<span>⚡</span> EXECUTE';
  }
};

async function loadDppProductsFleet() {
  try {
    const res = await fetch('/api/products');
    const data = await res.json();
    if (!data.success) return;

    document.getElementById('dpp-products-count').textContent = data.total;
    const tbody = document.getElementById('products-tbody');
    tbody.innerHTML = '';

    data.products.forEach(p => {
      const tr = document.createElement('tr');
      const isExceeded = p.svhc_threshold_exceeded;
      const verdictClass = isExceeded ? 'verdict-svhc' : (p.total_socs > 0 ? 'verdict-svhc' : 'verdict-clean');
      const verdictText = isExceeded ? 'DISCLOSURE REQUIRED (>0.1%)' : (p.total_socs > 0 ? 'TRACE SOC DECLARED' : 'PASSPORT CLEAN');

      tr.innerHTML = `
        <td>
          <strong style="color: var(--text-primary);">${p.product_name}</strong>
          <div style="font-size: 11px; color: var(--text-muted); font-family: var(--font-mono);">${p.brand_name || 'Generic Brand'} // ${p.batch_or_serial || 'Standard Batch'}</div>
        </td>
        <td><span class="tag-pill tag-default">${p.product_category || 'General'}</span></td>
        <td>
          <a href="${p.product_uri}" target="_blank" style="color: var(--tron-cyan); font-family: var(--font-mono); font-size: 11px;">
            ${p.product_uri}
          </a>
          ${p.gtin ? '<div style="font-family: var(--font-mono); font-size: 10px; color: var(--text-muted);">GTIN ' + p.gtin + '</div>' : ''}
        </td>
        <td>
          <span style="font-family: var(--font-mono); font-weight: 700; color: ${p.total_socs > 0 ? 'var(--tron-amber)' : 'var(--tron-green)'};">
            ${p.total_socs} SoC(s)
          </span>
        </td>
        <td>
          <span class="verdict-badge ${verdictClass}">${verdictText}</span>
        </td>
        <td>
          <div style="display: flex; gap: 6px;">
            <button class="tron-btn" style="padding: 3px 8px; font-size: 10px;" onclick="openProductPassportModal('${p.product_uri}')">
              VIEW PASSPORT
            </button>
            <a href="/dpp/${encodeURIComponent(p.product_uri.split('/').pop() || p.id)}" target="_blank" class="tron-btn" style="padding: 3px 8px; font-size: 10px; color: var(--tron-amber); border-color: var(--tron-amber);">
              LINK ↗
            </a>
            <a href="/api/products/${encodeURIComponent(p.product_uri)}/export?format=cirpass" target="_blank" class="tron-btn" style="padding: 3px 8px; font-size: 10px; color: var(--tron-green); border-color: var(--tron-green);">
              JSON-LD
            </a>
            <a href="${p.product_uri}" target="_blank" class="tron-btn" style="padding: 3px 8px; font-size: 10px; color: var(--tron-cyan); border-color: var(--tron-cyan);">
              WHATT.IO
            </a>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });

  } catch (err) {
    console.error('Failed to load products fleet:', err);
  }
}

// Open Product Chemical Passport Modal
window.openProductPassportModal = async function(productUri) {
  const modal = document.getElementById('modal-product-passport');
  const body = document.getElementById('prod-passport-body');
  document.getElementById('prod-passport-name').textContent = 'Loading...';
  modal.classList.add('active');

  try {
    const res = await fetch(`/api/products/${encodeURIComponent(productUri)}`);
    const data = await res.json();
    if (!data.success) {
      body.innerHTML = `<div style="color: var(--tron-crimson);">Failed to load passport: ${data.error}</div>`;
      return;
    }

    const p = data.product;
    const cleanId = encodeURIComponent(p.product_uri.split('/').pop() || p.id);
    const standaloneUrl = `${window.location.origin}/dpp/${cleanId}`;
    document.getElementById('prod-passport-name').textContent = p.product_name;

    const socRows = (p.substances || []).map(s => `
      <tr>
        <td><strong>${s.preferred_name}</strong><br><span style="font-family: var(--font-mono); font-size: 10px; color: var(--tron-cyan);">CAS ${s.cas_number}</span></td>
        <td>${s.component_name}</td>
        <td>${s.material_type || 'N/A'}</td>
        <td style="font-family: var(--font-mono); font-weight: 700; color: var(--tron-amber);">${s.concentration_w_w}% w/w</td>
        <td style="white-space: nowrap; text-align: center; min-width: 120px;"><span class="tag-pill ${s.threshold_exceeded ? 'tag-svhc' : 'tag-default'}">${s.threshold_exceeded ? 'EXCEEDS 0.1%' : 'TRACE (<0.1%)'}</span></td>
        <td style="font-size: 11px; color: var(--text-muted);">${s.cirpass_dpp?.dismantling_instructions || 'Standard WEEE disposal'}</td>
      </tr>
    `).join('');

    body.innerHTML = `
      <!-- Standalone Share / Direct URL Banner -->
      <div style="display: flex; gap: 8px; align-items: center; margin-bottom: 16px; background: rgba(0, 240, 255, 0.06); padding: 8px 12px; border: 1px solid var(--border-cyan); border-radius: var(--radius-sm);">
        <span style="font-family: var(--font-mono); font-size: 11px; color: var(--tron-cyan); font-weight: 700;">STANDALONE DOSSIER LINK:</span>
        <a href="${standaloneUrl}" target="_blank" style="font-family: var(--font-mono); font-size: 11px; color: #fff; text-decoration: underline;">${standaloneUrl}</a>
        <button class="tron-btn" style="padding: 2px 10px; font-size: 10px; margin-left: auto;" onclick="navigator.clipboard.writeText('${standaloneUrl}'); alert('Copied standalone dossier URL to clipboard!');">COPY URL</button>
      </div>

      <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 16px; margin-bottom: 16px;">
        <table class="data-table">
          <tr><th>Product URI</th><td><a href="${p.product_uri}" target="_blank" style="color: var(--tron-cyan);">${p.product_uri}</a></td></tr>
          <tr><th>Brand / Manufacturer</th><td>${p.brand_name || 'N/A'} // ${p.manufacturer || 'N/A'}</td></tr>
          <tr><th>Category</th><td>${p.product_category}</td></tr>
          <tr><th>GTIN / Barcode</th><td>${p.gtin || 'N/A'}</td></tr>
        </table>
        <div style="background: rgba(10, 20, 36, 0.7); border: 1px solid var(--border-dim); padding: 14px; border-radius: var(--radius-sm);">
          <div style="font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); margin-bottom: 4px;">COMPLIANCE VERDICT</div>
          <div style="font-size: 14px; font-weight: 700; color: ${p.compliance_verdict === 'CLEAN' ? 'var(--tron-green)' : 'var(--tron-crimson)'}; font-family: var(--font-mono);">
            ${p.compliance_verdict}
          </div>
          <div style="font-size: 12px; color: var(--text-secondary); margin-top: 6px;">
            Declared Substances of Concern: <strong>${p.total_socs}</strong>
          </div>
        </div>
      </div>

      <h4 style="font-size: 13px; color: var(--tron-cyan); font-family: var(--font-mono); margin: 16px 0 8px;">DECLARED SUBSTANCES OF CONCERN &amp; COMPONENTS</h4>
      <table class="data-table">
        <thead>
          <tr>
            <th>Substance</th>
            <th>Component</th>
            <th>Material</th>
            <th>Concentration</th>
            <th>Threshold Status</th>
            <th>Dismantling Instructions</th>
          </tr>
        </thead>
        <tbody>
          ${socRows.length > 0 ? socRows : '<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No Substances of Concern declared for this product.</td></tr>'}
        </tbody>
      </table>

      <div style="display: flex; justify-content: space-between; align-items: center; margin: 20px 0 8px;">
        <h4 style="font-size: 13px; color: var(--tron-green); font-family: var(--font-mono);">CIRPASS-2 CORE ONTOLOGY PASSPORT FRAGMENT</h4>
        <div style="display: flex; gap: 8px;">
          <a href="/api/products/${encodeURIComponent(p.product_uri)}/export?format=cirpass" target="_blank" class="tron-btn" style="padding: 3px 8px; font-size: 10px; color: var(--tron-green); border-color: var(--tron-green);">
            DOWNLOAD CIRPASS-2 JSON-LD
          </a>
          <a href="/api/products/${encodeURIComponent(p.product_uri)}/export?format=whattio" target="_blank" class="tron-btn" style="padding: 3px 8px; font-size: 10px; color: var(--tron-cyan); border-color: var(--tron-cyan);">
            DOWNLOAD WHATT.IO V2
          </a>
        </div>
      </div>

      <div class="code-box">
        <button class="copy-btn" onclick="navigator.clipboard.writeText(this.nextSibling.textContent); alert('Copied CIRPASS-2 JSON-LD!');">COPY</button>
        <pre style="white-space: pre-wrap; word-break: break-all; margin: 0;">${JSON.stringify(data.cirpass_jsonld, null, 2)}</pre>
      </div>
    `;

  } catch (err) {
    body.innerHTML = `<div style="color: var(--tron-crimson);">Failed to load passport: ${err.message}</div>`;
  }
};

// Reverse lookup: Load products containing a specific substance
async function loadSubstanceProducts(casNumber) {
  const countSpan = document.getElementById('dossier-prod-count');
  const tbody = document.getElementById('reverse-products-tbody');
  if (countSpan) countSpan.textContent = '...';
  if (tbody) tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color: var(--text-muted);">Searching circular product passports...</td></tr>';

  try {
    const res = await fetch(`/api/substances/${casNumber}/products`);
    const data = await res.json();
    if (!data.success) return;

    if (countSpan) countSpan.textContent = data.total_products_found;

    if (tbody) {
      if (data.products.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" style="text-align: center; padding: 24px; color: var(--text-muted); font-family: var(--font-mono);">
              NO REGISTERED DPP PRODUCTS CURRENTLY CONTAIN THIS SUBSTANCE.<br>
              <button class="tron-btn tron-btn-primary" style="margin-top: 10px; padding: 4px 12px; font-size: 11px;" onclick="document.getElementById('modal-dossier').classList.remove('active'); toggleBuilderSubstance('${casNumber}'); openBuilderModal();">
                + MAP THIS SUBSTANCE TO A DPP PRODUCT NOW
              </button>
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = '';
      data.products.forEach(p => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>
            <strong style="color: var(--text-primary);">${p.product_name}</strong>
            <div style="font-size: 10px; color: var(--text-muted);">${p.product_category || 'General'}</div>
          </td>
          <td>
            <a href="${p.product_uri}" target="_blank" style="color: var(--tron-cyan); font-family: var(--font-mono); font-size: 11px;">
              ${p.product_uri}
            </a>
          </td>
          <td>
            <strong>${p.component_name}</strong>
            <div style="font-size: 10px; color: var(--text-muted);">${p.material_type || 'Polymer'}</div>
          </td>
          <td style="font-family: var(--font-mono); font-weight: 700; color: var(--tron-amber);">
            ${p.concentration_w_w}% w/w
          </td>
          <td>
            <span class="tag-pill ${p.threshold_exceeded ? 'tag-svhc' : 'tag-default'}">
              ${p.threshold_exceeded ? 'EXCEEDS 0.1%' : 'TRACE (<0.1%)'}
            </span>
          </td>
          <td>
            <button class="tron-btn" style="padding: 3px 8px; font-size: 10px;" onclick="document.getElementById('modal-dossier').classList.remove('active'); openProductPassportModal('${p.product_uri}')">
              VIEW DPP &rarr;
            </button>
          </td>
        `;
        tbody.appendChild(tr);
      });
    }

  } catch (err) {
    console.error('Failed to load substance products:', err);
  }
}

// -------------------------------------------------------------
// 12. Image Studio Disabled in Open-Source Distribution
// -------------------------------------------------------------
window.generateSubstanceImage = async function() {
  showTronToast('AI Image Studio synthesis is disabled in the open-source SoC-Shield distribution.', 'warning');
};

window.generateActiveDossierImage = function() {
  window.generateSubstanceImage();
};

// Toast notification helper
function showTronToast(message, type = 'info') {
  let toast = document.getElementById('tron-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'tron-toast';
    toast.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      background: #010307;
      border: 1px solid var(--tron-cyan);
      color: #fff;
      font-family: var(--font-mono);
      font-size: 12px;
      padding: 12px 18px;
      border-radius: var(--radius-sm);
      box-shadow: 0 4px 24px rgba(0, 0, 0, 0.9), 0 0 16px rgba(0, 240, 255, 0.4);
      z-index: 10000;
      transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      transform: translateY(20px);
      opacity: 0;
      pointer-events: none;
      max-width: 400px;
    `;
    document.body.appendChild(toast);
  }

  if (type === 'error') {
    toast.style.borderColor = 'var(--tron-crimson)';
    toast.style.boxShadow = '0 4px 24px rgba(0, 0, 0, 0.9), 0 0 16px rgba(255, 0, 85, 0.4)';
  } else if (type === 'success') {
    toast.style.borderColor = 'var(--tron-cyan)';
    toast.style.boxShadow = '0 4px 24px rgba(0, 0, 0, 0.9), 0 0 16px rgba(0, 240, 255, 0.5)';
  } else {
    toast.style.borderColor = 'var(--tron-amber)';
    toast.style.boxShadow = '0 4px 24px rgba(0, 0, 0, 0.9), 0 0 16px rgba(245, 158, 11, 0.4)';
  }

  toast.innerHTML = message;
  toast.style.transform = 'translateY(0)';
  toast.style.opacity = '1';

  clearTimeout(window.__toastTimeout);
  window.__toastTimeout = setTimeout(() => {
    toast.style.transform = 'translateY(20px)';
    toast.style.opacity = '0';
  }, 5000);
}

// ==========================================================
// FLOATING "BACK TO SEARCH" PILL LISTENER
// ==========================================================
window.addEventListener('scroll', () => {
  const btnScrollTop = document.getElementById('btn-scroll-top');
  if (!btnScrollTop) return;
  if (window.scrollY > 280) {
    btnScrollTop.classList.add('visible');
  } else {
    btnScrollTop.classList.remove('visible');
  }
}, { passive: true });

document.addEventListener('DOMContentLoaded', () => {
  const btnScrollTop = document.getElementById('btn-scroll-top');
  if (btnScrollTop) {
    btnScrollTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      const searchInput = document.getElementById('search-input');
      if (searchInput) {
        setTimeout(() => searchInput.focus(), 350);
      }
    });
  }

  // Substances of Concern Start Screen:
  // Displays on initial startup unless explicitly bypassed via #nosplash or ?nosplash=1
  const forceSplash = window.location.hash === '#splash' || window.location.search.includes('splash=1');
  const skipSplash = window.location.hash === '#nosplash' || window.location.search.includes('nosplash=1');
  const forceStarter = window.location.hash === '#agent-boot' || window.location.search.includes('starter=1');

  if (skipSplash && !forceSplash) {
    const splash = document.getElementById('tron-splash-screen');
    if (splash) splash.style.display = 'none';
  } else if (forceStarter) {
    const splash = document.getElementById('tron-splash-screen');
    if (splash) splash.style.display = 'none';
    if (typeof openAgentStarter === 'function') openAgentStarter();
  } else {
    // Launch Substances of Concern splash screen & ignite 3D canvas
    if (typeof openTronSplash === 'function') {
      openTronSplash();
    }
  }

  // Auto-open legal modal if URL hash or search param specifies legal
  if (window.location.hash === '#legal' || window.location.search.includes('modal=legal')) {
    setTimeout(() => {
      if (typeof openLegalModal === 'function') openLegalModal();
    }, 400);
  }

  // Fetch runtime feature flags (defaults to zero-dependency standalone mode)
  window.SOC_RUNTIME_CONFIG = { standalone: true, auth_enabled: false, feed_sync_enabled: false, image_generation_enabled: false };
  fetch('/api/config')
    .then(r => r.json())
    .then(cfg => {
      if (cfg && cfg.success) {
        window.SOC_RUNTIME_CONFIG = cfg;
      }
      if (typeof updateHeaderUserUI === 'function') {
        updateHeaderUserUI();
      }
      if (cfg?.auth_enabled) {
        if (typeof verifySession === 'function') verifySession();
        if (skipSplash && !forceSplash && typeof isAuthenticated === 'function' && !isAuthenticated()) {
          if (typeof openAuthModal === 'function') openAuthModal('register');
        }
      }
    })
    .catch(() => {
      if (typeof updateHeaderUserUI === 'function') updateHeaderUserUI();
    });
});

// ==========================================================
// LEGAL DISCLAIMER & TERMS OF USE MODAL LOGIC
// ==========================================================
window.openLegalModal = function() {
  const modal = document.getElementById('modal-legal');
  if (modal) {
    modal.classList.add('active');
    modal.style.display = 'flex';
  }
};

window.closeLegalModal = function() {
  const modal = document.getElementById('modal-legal');
  if (modal) {
    modal.classList.remove('active');
    modal.style.display = 'none';
  }
};

window.toggleLegalAck = function(checkbox) {
  const btn = document.getElementById('btn-accept-legal');
  if (btn) {
    btn.style.opacity = checkbox.checked ? '1' : '0.7';
    if (checkbox.checked) {
      btn.classList.add('pulse');
    } else {
      btn.classList.remove('pulse');
    }
  }
};

window.acceptLegalTerms = function() {
  const checkbox = document.getElementById('legal-ack-checkbox');
  if (checkbox && !checkbox.checked) {
    checkbox.checked = true;
  }
  localStorage.setItem('whattio_soc_legal_ack', new Date().toISOString());
  closeLegalModal();
  showTronToast('✓ Legal Terms of Use acknowledged. "As-Is" data status recorded.', 'success');
};

// ==========================================================
// DEVELOPER HUB FAQ ACCORDION
// ==========================================================
window.toggleFaq = function(header) {
  if (!header || !header.parentElement) return;
  header.parentElement.classList.toggle('active');
};

// ==========================================================
// DATA PROVENANCE & UPSTREAM SYNC MODAL
// ==========================================================
window.openProvenanceModal = async function() {
  const modal = document.getElementById('modal-provenance');
  if (modal) {
    modal.classList.add('active');
    modal.style.display = 'flex';
  }
  
  const tbody = document.getElementById('modal-provenance-tbody');
  if (!tbody) return;
  
  try {
    const res = await fetch('/api/provenance');
    const data = await res.json();
    if (data.success && data.provenance?.sources) {
      const sources = data.provenance.sources;
      tbody.innerHTML = Object.entries(sources).map(([key, s]) => `
        <tr>
          <td style="font-family: var(--font-mono); font-weight: 700; color: var(--tron-cyan);">${s.name || key}</td>
          <td>${s.jurisdiction}</td>
          <td style="font-size: 11px; color: var(--text-secondary);">${s.scope}</td>
          <td><span class="tag-pill tag-rohs">${s.list_version || s.ingestion_mode || 'Official Registry'}</span></td>
          <td style="font-family: var(--font-mono); color: #a7f3d0;">${s.acquired_at || 'Live Polled'}</td>
          <td style="font-size: 11px; color: var(--text-muted);">${s.update_cycle || (s.record_counts ? Object.entries(s.record_counts).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ') : 'Periodic Sync')}</td>
          <td><a href="${s.official_url}" target="_blank" rel="noopener" style="color: var(--tron-cyan); text-decoration: none;">Official Portal &rarr;</a></td>
        </tr>
      `).join('');
    }
  } catch (err) {
    console.error('Failed to load provenance details:', err);
  }
};

window.closeProvenanceModal = function() {
  const modal = document.getElementById('modal-provenance');
  if (modal) {
    modal.classList.remove('active');
    modal.style.display = 'none';
  }
};

// ==========================================================
// WHATT.IO SINGLE SIGN-ON & FREE REGISTRATION GATE MODULE
// ==========================================================
const AUTH_STORAGE = {
  TOKEN: 'whatt_api_token',
  NAME: 'whatt_user_name',
  EMAIL: 'whatt_user_email',
  AVATAR: 'whatt_user_avatar',
  TEAM: 'whatt_team_name',
  ROLE: 'whatt_user_role',
  COMPANY: 'whatt_user_company'
};

function checkIsStaffClient(email) {
  if (!email || typeof email !== 'string') return false;
  return false;
}

window.isStandaloneMode = function() {
  return !(window.SOC_RUNTIME_CONFIG && window.SOC_RUNTIME_CONFIG.auth_enabled);
};

window.isAuthenticated = function() {
  if (window.isStandaloneMode()) return true;
  const token = localStorage.getItem(AUTH_STORAGE.TOKEN);
  const email = localStorage.getItem(AUTH_STORAGE.EMAIL);
  return !!(token && email);
};

window.getStoredUser = function() {
  if (window.isStandaloneMode()) {
    return {
      name: 'Standalone',
      email: 'standalone@localhost',
      avatar: '',
      team: 'Local Docker',
      role: 'Compliance Engineer',
      company: 'Self-Hosted Instance',
      isStaff: false
    };
  }
  if (!window.isAuthenticated()) return null;
  const email = localStorage.getItem(AUTH_STORAGE.EMAIL) || '';
  return {
    name: localStorage.getItem(AUTH_STORAGE.NAME) || email.split('@')[0],
    email,
    avatar: localStorage.getItem(AUTH_STORAGE.AVATAR) || '',
    team: localStorage.getItem(AUTH_STORAGE.TEAM) || 'whatt.io',
    role: localStorage.getItem(AUTH_STORAGE.ROLE) || 'DPP Professional',
    company: localStorage.getItem(AUTH_STORAGE.COMPANY) || '',
    isStaff: checkIsStaffClient(email)
  };
};

window.updateHeaderUserUI = function() {
  const btnAuth = document.getElementById('btn-header-auth');
  const userChip = document.getElementById('header-user-chip');
  const user = window.getStoredUser();

  if (user) {
    if (btnAuth) btnAuth.style.display = 'none';
    if (userChip) {
      userChip.style.display = 'inline-flex';
      const nameEl = document.getElementById('chip-user-name');
      const avatarEl = document.getElementById('chip-user-avatar');
      if (nameEl) nameEl.textContent = user.name;
      if (avatarEl) {
        if (user.avatar) {
          avatarEl.innerHTML = `<img src="${user.avatar}" alt="${user.name}">`;
        } else {
          avatarEl.textContent = (user.name || user.email || 'U').charAt(0).toUpperCase();
        }
      }

      // Update dropdown fields
      const dropAvatar = document.getElementById('drop-user-avatar');
      const dropName = document.getElementById('drop-user-name');
      const dropEmail = document.getElementById('drop-user-email');
      const dropCompany = document.getElementById('drop-user-company');
      const dropRole = document.getElementById('drop-user-role');
      const dropTeam = document.getElementById('drop-user-team');
      const btnMenuAudience = document.getElementById('btn-menu-audience');

      if (dropAvatar) {
        if (user.avatar) {
          dropAvatar.innerHTML = `<img src="${user.avatar}" alt="${user.name}">`;
        } else {
          dropAvatar.textContent = (user.name || user.email || 'U').charAt(0).toUpperCase();
        }
      }
      if (dropName) dropName.textContent = user.name;
      if (dropEmail) dropEmail.textContent = user.email;
      if (dropCompany) dropCompany.textContent = user.company ? `🏢 ${user.company}` : '🏢 whatt.io Ecosystem';
      if (dropRole) dropRole.textContent = user.role;
      if (dropTeam) dropTeam.textContent = user.team || 'whatt.io Community';
      if (btnMenuAudience) {
        btnMenuAudience.style.display = user.isStaff ? 'flex' : 'none';
      }
    }

    // Update Splash button subtext if on splash screen
    const splashSubtext = document.querySelector('.splash-enter-subtext');
    if (splashSubtext) {
      splashSubtext.innerHTML = `<span style="color: var(--tron-green); font-family: var(--font-mono);">⚡ WELCOME BACK, <strong>${user.name.toUpperCase()}</strong> // WHATT.IO FREE PASS ACTIVE &bull; PRESS [ENTER] TO ACCESS</span>`;
    }
  } else {
    const authEnabled = Boolean(window.SOC_RUNTIME_CONFIG && window.SOC_RUNTIME_CONFIG.auth_enabled);
    if (btnAuth) btnAuth.style.display = authEnabled ? 'inline-flex' : 'none';
    if (userChip) userChip.style.display = 'none';
    const dropMenu = document.getElementById('user-profile-dropdown');
    if (dropMenu) dropMenu.style.display = 'none';

    const splashSubtext = document.querySelector('.splash-enter-subtext');
    if (splashSubtext) {
      splashSubtext.innerHTML = authEnabled
        ? `<span>PRESS <code>[ENTER]</code> OR CLICK TO PROCEED TO FREE REGISTRATION</span>`
        : `<span>PRESS <code>[ENTER]</code> OR CLICK TO LAUNCH STANDALONE DATABASE</span>`;
    }
  }
};

window.verifySession = async function() {
  const token = localStorage.getItem(AUTH_STORAGE.TOKEN);
  if (!token) {
    window.updateHeaderUserUI();
    return;
  }

  try {
    const res = await fetch('/api/v1/auth/me', {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (res.ok) {
      const data = await res.json();
      if (data.authenticated && data.user) {
        const u = data.user;
        const team = data.team?.name || '';
        localStorage.setItem(AUTH_STORAGE.NAME, u.name || '');
        localStorage.setItem(AUTH_STORAGE.EMAIL, u.email || '');
        if (u.profile_photo) localStorage.setItem(AUTH_STORAGE.AVATAR, u.profile_photo);
        if (team) localStorage.setItem(AUTH_STORAGE.TEAM, team);
        if (u.role) localStorage.setItem(AUTH_STORAGE.ROLE, u.role);
        if (u.company) localStorage.setItem(AUTH_STORAGE.COMPANY, u.company);
        window.updateHeaderUserUI();
      }
    } else if (res.status === 401) {
      console.warn('Session verification notice: Token expired or requires re-authentication.');
      localStorage.removeItem(AUTH_STORAGE.TOKEN);
      window.updateHeaderUserUI();
    }
  } catch (err) {
    console.warn('Background session verification check bypassed (network/offline):', err.message);
  }
};

window.toggleUserDropdown = function(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('user-profile-dropdown');
  if (menu) {
    const isShowing = menu.style.display === 'block';
    menu.style.display = isShowing ? 'none' : 'block';
  }
};

// Global click listener to close user dropdown when clicking outside
document.addEventListener('click', (e) => {
  const menu = document.getElementById('user-profile-dropdown');
  const chip = document.getElementById('header-user-chip');
  if (menu && menu.style.display === 'block') {
    if (!menu.contains(e.target) && !chip?.contains(e.target)) {
      menu.style.display = 'none';
    }
  }
});

window.logoutUser = function() {
  fetch('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem(AUTH_STORAGE.TOKEN);
  localStorage.removeItem(AUTH_STORAGE.NAME);
  localStorage.removeItem(AUTH_STORAGE.EMAIL);
  localStorage.removeItem(AUTH_STORAGE.AVATAR);
  localStorage.removeItem(AUTH_STORAGE.TEAM);
  localStorage.removeItem(AUTH_STORAGE.ROLE);
  localStorage.removeItem(AUTH_STORAGE.COMPANY);
  localStorage.removeItem('whattio_soc_agent_booted');

  window.updateHeaderUserUI();
  if (typeof showTronToast === 'function') {
    showTronToast('✓ Signed out of whatt.io session.', 'info');
  }
};
function getWhattAuthModal() {
  return document.getElementById('whattio-auth-modal') || document.getElementById('agent-starter-overlay');
}

window.openAuthModal = function(activeTab = 'login') {
  if (!(window.SOC_RUNTIME_CONFIG && window.SOC_RUNTIME_CONFIG.auth_enabled)) {
    return;
  }
  const modal = getWhattAuthModal();
  if (modal) {
    modal.classList.remove('closing');
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    window.switchWhattAuthTab(activeTab);
  }
};

window.closeAuthModal = function() {
  const modal = getWhattAuthModal();
  if (modal) {
    modal.classList.add('closing');
    setTimeout(() => {
      modal.style.display = 'none';
      modal.classList.remove('closing');
      document.body.style.overflow = '';
    }, 200);
  }
};

window.closeWhattAuthModal = window.closeAuthModal;
window.openAgentStarter = window.openAuthModal;
window.closeAgentStarter = window.closeAuthModal;
window.acknowledgeAgentStarter = window.closeAuthModal;

window.backToSplashFromStarter = function() {
  window.closeAuthModal();
  setTimeout(() => {
    window.openTronSplash();
  }, 200);
};

window.handleWhattAuthBackdropClick = function(e) {
  if (e.target && (e.target.id === 'whattio-auth-modal' || e.target.id === 'agent-starter-overlay')) {
    window.closeAuthModal();
  }
};

// Global escape key listener to dismiss modal
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const modal = getWhattAuthModal();
    if (modal && modal.style.display !== 'none') {
      window.closeAuthModal();
    }
  }
});

window.switchWhattAuthTab = function(tab) {
  const btnLogin = document.getElementById('whatt-tab-login') || document.getElementById('tab-btn-login');
  const btnReg = document.getElementById('whatt-tab-register') || document.getElementById('tab-btn-register');
  const formLogin = document.getElementById('whatt-form-login') || document.getElementById('auth-form-login');
  const formReg = document.getElementById('whatt-form-register') || document.getElementById('auth-form-register');
  const alertBox = document.getElementById('whatt-auth-alert') || document.getElementById('auth-alert-box');

  if (alertBox) {
    alertBox.style.display = 'none';
    alertBox.innerHTML = '';
    alertBox.className = 'whattio-auth-alert';
  }

  if (tab === 'register') {
    if (btnLogin) btnLogin.classList.remove('active');
    if (btnReg) btnReg.classList.add('active');
    if (formLogin) formLogin.style.display = 'none';
    if (formReg) formReg.style.display = 'flex';
    setTimeout(() => {
      (document.getElementById('whatt-reg-name') || document.getElementById('reg-name'))?.focus();
    }, 100);
  } else {
    if (btnLogin) btnLogin.classList.add('active');
    if (btnReg) btnReg.classList.remove('active');
    if (formLogin) formLogin.style.display = 'flex';
    if (formReg) formReg.style.display = 'none';
    setTimeout(() => {
      (document.getElementById('whatt-login-email') || document.getElementById('login-email'))?.focus();
    }, 100);
  }
};

window.switchAuthTab = window.switchWhattAuthTab;

window.toggleWhattPwd = function(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    btn.textContent = '🔒';
    btn.title = 'Hide password';
  } else {
    input.type = 'password';
    btn.textContent = '👁';
    btn.title = 'Show password';
  }
};

window.togglePasswordVisibility = window.toggleWhattPwd;

function showWhattAuthAlert(message, type = 'error') {
  const alertBox = document.getElementById('whatt-auth-alert') || document.getElementById('auth-alert-box');
  if (!alertBox) return;
  alertBox.style.display = 'block';
  alertBox.className = `whattio-auth-alert ${type}`;
  const icon = type === 'error' ? '⚠️' : (type === 'info' ? 'ℹ️' : '✓');
  const hasIcon = typeof message === 'string' && (/^[⚠️✉️ℹ️✓]/.test(message) || message.includes('<strong>CONFIRMATION'));
  alertBox.innerHTML = `<span>${hasIcon ? '' : icon + ' '}${message}</span>`;
}

function showAuthAlert(message) {
  showWhattAuthAlert(message, 'error');
}

// -------------------------------------------------------------
// Standards whatt.io v2 Login (email, password)
// -------------------------------------------------------------
window.handleWhattLoginSubmit = async function(e) {
  e.preventDefault();
  const alertBox = document.getElementById('whatt-auth-alert') || document.getElementById('auth-alert-box');
  if (alertBox) alertBox.style.display = 'none';

  const emailInput = document.getElementById('whatt-login-email') || document.getElementById('login-email');
  const pwdInput = document.getElementById('whatt-login-password') || document.getElementById('login-password');
  const email = emailInput?.value.trim();
  const password = pwdInput?.value;

  if (!email || !password) {
    showWhattAuthAlert('Please enter your email and password.', 'error');
    return;
  }

  const btn = document.getElementById('whatt-submit-login') || document.getElementById('btn-submit-login');
  const spinner = document.getElementById('whatt-spinner-login') || document.getElementById('spinner-login');
  const text = document.getElementById('whatt-text-login') || document.getElementById('text-login');

  if (btn) btn.disabled = true;
  if (spinner) spinner.style.display = 'inline-block';
  if (text) text.textContent = 'AUTHENTICATING...';

  try {
    const res = await fetch('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      const errMsg = data.error || data.message || 'Invalid whatt.io credentials. Please check your password.';
      const lower = errMsg.toLowerCase();
      if (lower.includes('verify') || lower.includes('unverified') || lower.includes('confirmation')) {
        showWhattAuthAlert(`✉️ <strong>Email verification required</strong><br>${errMsg}<br><small style="color:#94a3b8">Please check your inbox or spam folder for the link sent by whatt.io.</small>`, 'error');
      } else {
        showWhattAuthAlert(errMsg, 'error');
      }
      return;
    }

    // Success! Save session tokens and user info
    localStorage.setItem(AUTH_STORAGE.TOKEN, data.token);
    localStorage.setItem(AUTH_STORAGE.NAME, data.user?.name || email.split('@')[0]);
    localStorage.setItem(AUTH_STORAGE.EMAIL, data.user?.email || email);
    if (data.user?.profile_photo) {
      localStorage.setItem(AUTH_STORAGE.AVATAR, data.user.profile_photo);
    }
    if (data.team?.name) {
      localStorage.setItem(AUTH_STORAGE.TEAM, data.team.name);
    }
    if (data.user?.role) {
      localStorage.setItem(AUTH_STORAGE.ROLE, data.user.role);
    }
    if (data.user?.company) {
      localStorage.setItem(AUTH_STORAGE.COMPANY, data.user.company);
    }

    const timestamp = new Date().toISOString();
    localStorage.setItem('whattio_soc_agent_booted', timestamp);
    localStorage.setItem('whattio_soc_legal_ack', timestamp);

    window.updateHeaderUserUI();
    window.closeAuthModal();

    // Close splash if open
    const splash = document.getElementById('tron-splash-screen');
    if (splash) {
      splash.classList.add('splash-exit');
      setTimeout(() => {
        splash.style.display = 'none';
        splash.classList.remove('splash-exit');
        if (window.TronSplashCanvas && typeof window.TronSplashCanvas.stop === 'function') {
          window.TronSplashCanvas.stop();
        }
        document.body.style.overflow = '';
      }, 450);
    }

    if (typeof showTronToast === 'function') {
      showTronToast(`⚡ WELCOME BACK, ${(data.user?.name || email).toUpperCase()} // ACCESS GRANTED`, 'success');
    }
  } catch (err) {
    showWhattAuthAlert(`Network error: ${err.message}. Please try again.`, 'error');
  } finally {
    if (btn) btn.disabled = false;
    if (spinner) spinner.style.display = 'none';
    if (text) text.textContent = 'SIGN IN WITH WHATT.IO →';
  }
};

window.handleAuthLogin = window.handleWhattLoginSubmit;

// -------------------------------------------------------------
// Standards whatt.io v2 Register (name, email, password, password_confirmation)
// -------------------------------------------------------------
window.handleWhattRegisterSubmit = async function(e) {
  e.preventDefault();
  const alertBox = document.getElementById('whatt-auth-alert') || document.getElementById('auth-alert-box');
  if (alertBox) alertBox.style.display = 'none';

  const nameInput = document.getElementById('whatt-reg-name') || document.getElementById('reg-name');
  const emailInput = document.getElementById('whatt-reg-email') || document.getElementById('reg-email');
  const pwdInput = document.getElementById('whatt-reg-password') || document.getElementById('reg-password');
  const confirmInput = document.getElementById('whatt-reg-confirm') || document.getElementById('reg-password-confirm');

  const name = nameInput?.value.trim();
  const email = emailInput?.value.trim();
  const password = pwdInput?.value;
  const passwordConfirm = confirmInput?.value;

  if (!name || !email || !password) {
    showWhattAuthAlert('Please fill in your name, work email, and password.', 'error');
    return;
  }

  if (password.length < 8) {
    showWhattAuthAlert('Password must be at least 8 characters long.', 'error');
    return;
  }

  if (password !== passwordConfirm) {
    showWhattAuthAlert('Passwords do not match. Please re-enter.', 'error');
    return;
  }

  const btn = document.getElementById('whatt-submit-register') || document.getElementById('btn-submit-register');
  const spinner = document.getElementById('whatt-spinner-register') || document.getElementById('spinner-register');
  const text = document.getElementById('whatt-text-register') || document.getElementById('text-register');

  if (btn) btn.disabled = true;
  if (spinner) spinner.style.display = 'inline-block';
  if (text) text.textContent = 'CREATING ACCOUNT...';

  try {
    const res = await fetch('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        email,
        password,
        password_confirmation: passwordConfirm
      })
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      const isTaken = data.isTaken || res.status === 409 || (data.error && (data.error.includes('already registered') || data.error.includes('already been taken')));
      if (isTaken) {
        const loginEmail = document.getElementById('whatt-login-email');
        if (loginEmail) loginEmail.value = email;
        showWhattAuthAlert(`⚠️ ${data.error || 'This email is already registered.'}<br><button type="button" class="whattio-text-link" style="margin-top:6px;display:inline-block;" onclick="switchWhattAuthTab('login')">👉 Switch to Sign In</button>`, 'error');
      } else {
        showWhattAuthAlert(data.error || data.message || 'Registration failed.', 'error');
      }
      return;
    }

    // Check if whatt.io requires email verification or token is pending
    if (data.requiresVerification || !data.token) {
      const loginEmail = document.getElementById('whatt-login-email');
      if (loginEmail) loginEmail.value = email;

      showWhattAuthAlert(
        `✉️ <strong>CONFIRMATION LINK SENT!</strong><br>` +
        `whatt.io has sent an activation link to <strong>${email}</strong>.<br>` +
        `Please open your inbox, click the link to verify your account, then sign in.<br>` +
        `<button type="button" class="whattio-text-link" style="margin-top:8px;display:inline-block;color:#00f0ff;font-weight:700;" onclick="switchWhattAuthTab('login')">👉 Go to Sign In</button>`,
        'info'
      );
      return;
    }

    // Registration succeeded with immediate token
    if (data.token) {
      localStorage.setItem(AUTH_STORAGE.TOKEN, data.token);
      localStorage.setItem(AUTH_STORAGE.NAME, data.user?.name || name);
      localStorage.setItem(AUTH_STORAGE.EMAIL, data.user?.email || email);
      if (data.user?.profile_photo) {
        localStorage.setItem(AUTH_STORAGE.AVATAR, data.user.profile_photo);
      }
      if (data.team?.name) {
        localStorage.setItem(AUTH_STORAGE.TEAM, data.team.name);
      }
    }

    const timestamp = new Date().toISOString();
    localStorage.setItem('whattio_soc_agent_booted', timestamp);
    localStorage.setItem('whattio_soc_legal_ack', timestamp);

    window.updateHeaderUserUI();
    window.closeAuthModal();

    // Close splash if open
    const splash = document.getElementById('tron-splash-screen');
    if (splash) {
      splash.classList.add('splash-exit');
      setTimeout(() => {
        splash.style.display = 'none';
        splash.classList.remove('splash-exit');
        if (window.TronSplashCanvas && typeof window.TronSplashCanvas.stop === 'function') {
          window.TronSplashCanvas.stop();
        }
        document.body.style.overflow = '';
      }, 450);
    }

    if (typeof showTronToast === 'function') {
      showTronToast(`⚡ WELCOME TO WHATT.IO, ${name.toUpperCase()} // FREE PASS ACTIVATED`, 'success');
    }
  } catch (err) {
    showWhattAuthAlert(`Network error: ${err.message}. Please try again.`, 'error');
  } finally {
    if (btn) btn.disabled = false;
    if (spinner) spinner.style.display = 'none';
    if (text) text.textContent = 'CREATE WHATT.IO ACCOUNT →';
  }
};

window.handleAuthRegister = window.handleWhattRegisterSubmit;

window.ensureAuthenticated = function(actionLabel = 'perform this action') {
  if (window.isAuthenticated()) return true;
  window.openAuthModal('login');
  if (typeof showTronToast === 'function') {
    showTronToast(`⚡ Please sign in with whatt.io to ${actionLabel}.`, 'warning');
  }
  return false;
};

// ==========================================================
// CHEMIS-TRON // TRON MOLECULAR SPLASH LOGIC
// ==========================================================
function handleSplashKey(e) {
  if (e.key === 'Enter' || e.key === ' ') {
    window.enterSystemFromSplash();
  }
}

window.openTronSplash = function() {
  const splash = document.getElementById('tron-splash-screen');
  window.closeAuthModal();
  if (splash) {
    splash.classList.remove('splash-exit');
    splash.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    if (window.TronSplashCanvas && typeof window.TronSplashCanvas.start === 'function') {
      window.TronSplashCanvas.start();
    }
  }
  window.addEventListener('keydown', handleSplashKey);
  window.updateHeaderUserUI();
};

window.enterSystemFromSplash = function() {
  const splash = document.getElementById('tron-splash-screen');
  window.removeEventListener('keydown', handleSplashKey);

  if (splash) {
    splash.classList.add('splash-exit');
    setTimeout(() => {
      splash.style.display = 'none';
      splash.classList.remove('splash-exit');
      if (window.TronSplashCanvas && typeof window.TronSplashCanvas.stop === 'function') {
        window.TronSplashCanvas.stop();
      }
      document.body.style.overflow = '';
    }, 450);
  }

  if (window.isStandaloneMode()) {
    if (typeof showTronToast === 'function') {
      showTronToast('🛡️ SOC-SHIELD STANDALONE MODE // ALL PROTOCOLS ACTIVE', 'success');
    }
  } else if (window.isAuthenticated()) {
    const user = window.getStoredUser();
    if (typeof showTronToast === 'function') {
      showTronToast(`⚡ WELCOME BACK, ${user?.name?.toUpperCase() || 'USER'} // ACCESS GRANTED`, 'success');
    }
  } else {
    setTimeout(() => {
      window.openAuthModal('login');
    }, 460);
  }
};

// ==========================================================
// AUDIENCE INTELLIGENCE ADMIN PANEL
// ==========================================================
window.openAudienceModal = async function() {
  const modal = document.getElementById('modal-audience');
  if (!modal) return;
  modal.style.display = 'flex';
  modal.classList.add('active');

  const user = window.getStoredUser();
  const token = localStorage.getItem(AUTH_STORAGE.TOKEN);

  try {
    const res = await fetch(`/api/admin/audience?email=${encodeURIComponent(user?.email || '')}`, {
      headers: {
        'Authorization': `Bearer ${token || ''}`,
        'x-user-email': user?.email || ''
      }
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      if (typeof showTronToast === 'function') {
        showTronToast(`Audience view restricted: ${data.error || 'Admin access required'}`, 'warning');
      }
      return;
    }

    document.getElementById('aud-stat-total').textContent = (data.total_members || 0).toLocaleString();
    document.getElementById('aud-stat-subscribers').textContent = (data.newsletter_subscribers || 0).toLocaleString();
    document.getElementById('aud-stat-rate').textContent = `${data.subscriber_rate_pct || 100}% Subscriber Rate`;

    // Render roles
    const rolesContainer = document.getElementById('aud-roles-container');
    if (rolesContainer) {
      if (data.roles && data.roles.length > 0) {
        rolesContainer.innerHTML = data.roles.map(r => `
          <div class="audience-role-pill">
            <span>${r.role || 'Unspecified Focus'}</span>
            <span class="count">${r.count}</span>
          </div>
        `).join('');
      } else {
        rolesContainer.innerHTML = `<span style="font-size: 11px; color: var(--text-muted);">No role entries recorded yet.</span>`;
      }
    }

    // Render recent member rows
    const tbody = document.getElementById('aud-table-body');
    if (tbody) {
      if (data.recent_members && data.recent_members.length > 0) {
        tbody.innerHTML = data.recent_members.map(m => {
          const joinedDate = m.registered_at ? new Date(m.registered_at).toLocaleDateString() : 'Recent';
          return `
            <tr>
              <td><strong>${m.name}</strong></td>
              <td><code style="color: var(--tron-cyan);">${m.email}</code></td>
              <td>${m.company || '<span style="color: var(--text-muted);">-</span>'}</td>
              <td><span style="font-size: 11px; color: #a7f3d0;">${m.role || 'Professional'}</span></td>
              <td>${m.newsletter_opt_in ? '<span style="color: var(--tron-green); font-weight: 700;">✓ YES</span>' : '<span style="color: var(--text-muted);">NO</span>'}</td>
              <td style="font-size: 11px; color: var(--text-muted);">${joinedDate}</td>
              <td style="font-family: var(--font-mono); font-weight: 700;">${m.login_count || 1}</td>
            </tr>
          `;
        }).join('');
      } else {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 30px;">No registered members recorded yet. Be the first to register!</td></tr>`;
      }
    }
  } catch (err) {
    if (typeof showTronToast === 'function') {
      showTronToast(`Failed to load audience telemetry: ${err.message}`, 'error');
    }
  }
};

window.closeAudienceModal = function() {
  const modal = document.getElementById('modal-audience');
  if (modal) {
    modal.classList.remove('active');
    modal.style.display = 'none';
  }
};

window.exportAudienceCsv = function() {
  const user = window.getStoredUser();
  const emailParam = encodeURIComponent(user?.email || '');
  window.open(`/api/admin/audience/export?email=${emailParam}`, '_blank');
  if (typeof showTronToast === 'function') {
    showTronToast('📥 Exporting audience leads CSV...', 'success');
  }
};
