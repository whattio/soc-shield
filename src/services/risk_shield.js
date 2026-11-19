/**
 * Project: SOC-Shield
 * Multi-Regional Chemical Risk Mapping & Sense-Making Engine
 * 
 * Harmonizes chemical risk profiles across three regional tiers:
 * - Tier 1: The "Compliance Gate" (EU REACH SVHC, RoHS, Stockholm POPs, Annex XIV) - Legal Necessity (Severity 2 / CRITICAL)
 * - Tier 2: The "Horizon Watch" (Sweden KemI PRIO) - Strategic R&D & Pre-emptive Phase-Out (Severity 1 / STRATEGIC)
 * - Tier 3: The "Export Expansion" (US TSCA & California Proposition 65) - Regional Market Access (Severity 1 / REGIONAL)
 */

// Authoritative Proposition 65 canonical CAS registry lookup for high-priority regulated chemicals
const KNOWN_PROP65_CAS = new Set([
  // Heavy Metals & Inorganics
  '7439-92-1', // Lead
  '7440-43-9', // Cadmium
  '7440-38-2', // Arsenic
  '7440-41-7', // Beryllium
  '7440-02-0', // Nickel
  '7439-97-6', // Mercury
  '1309-64-4', // Antimony trioxide
  '7440-48-4', // Cobalt
  '1333-82-0', // Chromium trioxide (Cr VI)
  '7778-50-9', // Potassium dichromate (Cr VI)
  '7789-00-6', // Potassium chromate (Cr VI)
  '7775-11-3', // Sodium chromate (Cr VI)
  '10588-01-9', // Sodium dichromate (Cr VI)
  '13765-19-0', // Calcium chromate (Cr VI)
  '7789-06-2', // Strontium chromate (Cr VI)
  '1344-37-2', // Lead sulfochromate yellow
  // Phthalates & Plasticizers
  '117-81-7',  // DEHP (Bis(2-ethylhexyl) phthalate)
  '84-74-2',   // DBP (Dibutyl phthalate)
  '85-68-7',   // BBP (Benzyl butyl phthalate)
  '84-69-5',   // DIBP (Diisobutyl phthalate)
  '28553-12-0', // DINP (Diisononyl phthalate)
  '26761-40-0', // DIDP (Diisodecyl phthalate)
  '84-75-3',   // DnHP (Di-n-hexyl phthalate)
  '131-18-0',  // Dipentyl phthalate
  '131-11-3',  // Dimethyl phthalate
  '84-61-7',   // Dicyclohexyl phthalate (DCHP)
  // Bisphenols
  '80-05-7',   // Bisphenol A (BPA)
  '1478-61-1', // Bisphenol AF (BPAF)
  '80-09-1',   // Bisphenol S (BPS)
  '77-40-7',   // Bisphenol B (BPB)
  '620-92-8',  // Bisphenol F (BPF)
  // PFAS Forever Chemicals
  '335-67-1',  // PFOA (Perfluorooctanoic acid)
  '3825-26-1', // Ammonium pentadecafluorooctanoate (APFO)
  '1763-23-1', // PFOS (Perfluorooctane sulfonic acid)
  '2795-39-3', // Potassium perfluorooctanesulfonate
  '375-95-1',  // PFNA (Perfluorononanoic acid)
  '335-76-2',  // PFDA (Perfluorodecanoic acid)
  '2058-94-8', // PFUnDA (Perfluoroundecanoic acid)
  '307-55-1',  // PFDoDA (Perfluorododecanoic acid)
  '72629-94-8', // PFTrDA
  '376-06-7',  // PFTeDA
  '13252-13-6', // HFPO-DA / GenX
  // Carcinogens & Volatile Organics (VOCs)
  '71-43-2',   // Benzene
  '50-00-0',   // Formaldehyde
  '75-01-4',   // Vinyl chloride
  '79-01-6',   // Trichloroethylene (TCE)
  '127-18-4',  // Tetrachloroethylene (PCE)
  '123-91-1',  // 1,4-Dioxane
  '75-21-8',   // Ethylene oxide
  '75-09-2',   // Dichloromethane / Methylene chloride
  '67-66-3',   // Chloroform
  '100-41-4',  // Ethylbenzene
  '100-42-5',  // Styrene
  '107-13-1',  // Acrylonitrile
  '106-99-0',  // 1,3-Butadiene
  '96-18-4',   // 1,2,3-Trichloropropane
  '106-89-8',  // Epichlorohydrin
  '108-88-3',  // Toluene
  // Flame Retardants & Organotins
  '115-96-8',  // TCEP (Tris(2-chloroethyl) phosphate)
  '13674-87-8', // TDCPP (Tris(1,3-dichloro-2-propyl) phosphate)
  '1163-19-5', // Decabromodiphenyl ether (DecaBDE)
  '25637-99-4', // Hexabromocyclododecane (HBCD)
  '56-35-9',   // Tributyltin oxide (TBTO)
  '683-18-1',  // Dibutyltin dichloride (DBTC)
  // Mineral Fibers & Silicas
  '1332-21-4', // Asbestos
  '14808-60-7' // Crystalline silica (respirable size)
]);

/**
 * Generate a multi-regional RiskProfile for a substance
 * @param {Object} substance - Canonical substance entity from database
 * @returns {Object} Structured RiskProfile matching SOC-Shield technical specification
 */
function generateRiskProfile(substance) {
  const cas = (substance.identifiers?.cas_number || '').trim();
  const categories = substance.concern_categories || [];

  // ==========================================
  // TIER 1: The "Compliance Gate" (EU & RoHS)
  // ==========================================
  const isSvhc = !!substance.regulatory_status?.echa_svhc?.is_listed;
  const isRohs = !!substance.regulatory_status?.rohs_restricted?.is_restricted;
  const isAnnexXiv = !!substance.regulatory_status?.reach_annex_xiv?.is_listed;
  const isPop = !!substance.regulatory_status?.stockholm_pop?.is_listed;
  const isAnnexXvii = !!substance.regulatory_status?.reach_annex_xvii?.is_restricted;

  // Immediate legal violation trigger: REACH SVHC Candidate OR RoHS Restricted OR Stockholm POP OR Annex XIV Authorisation
  const isEuViolation = isSvhc || isRohs || isPop || isAnnexXiv;

  let esprHazardLevel = 'Low';
  if (isPop || isAnnexXiv) {
    esprHazardLevel = 'High (Critical Banned)';
  } else if (isSvhc || isRohs) {
    esprHazardLevel = 'High';
  } else if (categories.includes('CMR_1A_1B') || categories.includes('PFAS_FOREVER_CHEMICAL')) {
    esprHazardLevel = 'Medium';
  }

  const euCompliance = {
    is_svhc: isSvhc,
    is_rohs: isRohs,
    is_restricted: isAnnexXiv || isAnnexXvii || isPop,
    is_pop: isPop,
    is_annex_xiv: isAnnexXiv,
    is_annex_xvii: isAnnexXvii,
    espr_hazard_level: esprHazardLevel,
    status: isEuViolation ? 'Action Required' : 'Compliant',
    legal_basis: isPop ? 'Stockholm POPs Regulation (EU) 2019/1021' : 
                 (isRohs ? 'RoHS Directive 2011/65/EU' : 
                 (isAnnexXiv ? 'REACH Regulation (EC) 1907/2006 Annex XIV (Authorisation List)' :
                 (isSvhc ? 'REACH Regulation (EC) 1907/2006 Article 57 (SVHC Candidate)' : 'Standard EU Harmonised Framework'))),
    dpp_action: isEuViolation 
      ? 'Mandatory chemical safety warning and circular substitution declaration required in Digital Product Passport (DPP).'
      : 'No mandatory EU chemical restriction triggered under Compliance Gate.'
  };

  // ==========================================
  // TIER 2: The "Horizon Watch" (Sweden / KemI PRIO & EU Annex XVII)
  // ==========================================
  const prioLevel = substance.prio_status?.priority_level || 'None';
  const hasEchaOrigin = !!substance.sources_provenance?.echa_chem?.linked;
  const isPrioPhaseOut = prioLevel === 'Phase-out' && hasEchaOrigin;
  const isPrioRiskReduction = prioLevel === 'Priority risk-reduction' || isAnnexXvii;
  const isPrioRisk = isPrioPhaseOut || isAnnexXvii;

  let seRiskType = 'None';
  let seActionAdvice = 'Currently not on active EU Annex XVII or Swedish PRIO phase-out watchlist.';
  if (isPrioPhaseOut) {
    seRiskType = 'Pre-emptive Phase-out (KemI PRIO Criteria)';
    seActionAdvice = 'Meets Swedish KemI PRIO phase-out criteria based on verified hazard attributes. Plan greener substitution within 18-24 months.';
  } else if (isAnnexXvii) {
    seRiskType = 'EU REACH Annex XVII Restriction / Risk-Reduction';
    seActionAdvice = 'Subject to ECHA REACH Annex XVII restriction conditions and risk-reduction monitoring in European supply chains.';
  } else if (isPrioRiskReduction) {
    seRiskType = 'Strategic Risk-reduction';
    seActionAdvice = 'Targeted for active risk reduction under Nordic/EU environmental guidelines. Monitor green chemistry alternatives.';
  }

  const seStrategicWarning = {
    is_pri_risk: isPrioRisk,
    priority_level: prioLevel,
    risk_type: seRiskType,
    hazard_criteria: substance.prio_status?.hazard_criteria || [],
    action_advice: seActionAdvice
  };

  // ==========================================
  // TIER 3: The "Export Expansion" (USA / Prop 65 & TSCA)
  // ==========================================
  const isCarc = !!substance.toxicology?.carcinogenicity?.is_carcinogenic || categories.includes('CMR_1A_1B') || categories.includes('CARCINOGEN');
  const isEd = !!substance.toxicology?.endocrine_disruption?.is_disruptor || categories.includes('ENDOCRINE_DISRUPTOR');
  const isHeavyMetal = categories.includes('HEAVY_METAL');
  const isPfas = categories.includes('PFAS_FOREVER_CHEMICAL');

  // California Proposition 65 determination (authoritative OEHHA listing first; curated high-priority CAS fallback)
  const isProp65Official = !!substance.regulatory_status?.california_prop65?.is_listed;
  const isProp65Explicit = KNOWN_PROP65_CAS.has(cas);
  const isProp65 = isProp65Official || isProp65Explicit;

  // US TSCA context (only flag known TSCA Sec 6(h) PBT / POP / PFAS priorities; never claim full TSCA inventory bulk sync)
  const isTscaListed = null;
  const isTscaRestricted = isPfas || isPop || cas === '1163-19-5' || cas === '732-26-3'; // TSCA Sec 6(h) PBT

  let prop65WarningStatement = null;
  if (isProp65) {
    const oehhaDesc = (substance.regulatory_status?.california_prop65?.toxicity_statement || '').toLowerCase();
    const oehhaCarc = isCarc || oehhaDesc.includes('cancer');
    const oehhaRepro = isEd || oehhaDesc.includes('reproductive') || oehhaDesc.includes('developmental');
    if (oehhaCarc && oehhaRepro) {
      prop65WarningStatement = 'WARNING: This product can expose you to chemicals known to the State of California to cause cancer and birth defects or other reproductive harm.';
    } else if (oehhaCarc) {
      prop65WarningStatement = 'WARNING: This product can expose you to chemicals known to the State of California to cause cancer.';
    } else {
      prop65WarningStatement = 'WARNING: This product can expose you to chemicals known to the State of California to cause birth defects or other reproductive harm.';
    }
  }

  const usMarketReadiness = {
    is_prop65: isProp65,
    is_tsca_listed: isTscaListed,
    is_tsca_restricted: isTscaRestricted,
    label_required: isProp65,
    warning_statement: prop65WarningStatement,
    action_advice: isProp65 
      ? 'This substance requires specific Prop 65 warning labels for California/US markets.'
      : 'No mandatory Proposition 65 consumer warning label identified for North American export.'
  };

  // ==========================================
  // SEVERITY & ALERT LEVEL RANKING
  // 0 = Safe / Nominal
  // 1 = Strategic Risk (Sweden) or Regional Risk (USA)
  // 2 = Legal Risk / Compliance Gate (EU)
  // ==========================================
  let severityScore = 0;
  let alertLevel = 'NOMINAL';

  if (isEuViolation) {
    severityScore = 2;
    alertLevel = 'CRITICAL';
  } else if (isPrioRisk) {
    severityScore = 1;
    alertLevel = 'STRATEGIC';
  } else if (isProp65) {
    severityScore = 1;
    alertLevel = 'REGIONAL';
  }

  return {
    substance_id: substance.id || `cas-${cas.replace(/\s+/g, '')}`,
    cas_number: cas,
    chemical_name: substance.identifiers?.preferred_name || 'Unknown Chemical',
    severity_score: severityScore, // 0 = Safe, 1 = Strategic/Regional, 2 = Legal Risk
    alert_level: alertLevel,        // 'CRITICAL' | 'STRATEGIC' | 'REGIONAL' | 'NOMINAL'
    eu_compliance: euCompliance,
    se_strategic_warning: seStrategicWarning,
    us_market_readiness: usMarketReadiness
  };
}

/**
 * Evaluates a list of substances in a Bill of Materials (BOM) against the 3 risk tiers
 * @param {Array} substances - Array of substance objects from database
 * @returns {Object} Comprehensive BOM Multi-Regional Risk Assessment
 */
function evaluateBomRiskProfile(substances) {
  if (!Array.isArray(substances)) return null;

  let maxSeverity = 0;
  let euViolationsCount = 0;
  let seStrategicCount = 0;
  let usProp65Count = 0;
  let safeCount = 0;

  const itemProfiles = substances.map(sub => {
    const profile = sub.risk_profile || generateRiskProfile(sub);
    if (profile.severity_score > maxSeverity) {
      maxSeverity = profile.severity_score;
    }
    if (profile.eu_compliance?.status === 'Action Required') euViolationsCount++;
    if (profile.se_strategic_warning?.is_pri_risk) seStrategicCount++;
    if (profile.us_market_readiness?.is_prop65) usProp65Count++;
    if (profile.severity_score === 0) safeCount++;

    return {
      cas_number: profile.cas_number,
      chemical_name: profile.chemical_name,
      severity_score: profile.severity_score,
      alert_level: profile.alert_level,
      risk_profile: profile
    };
  });

  const overallAlertLevel = maxSeverity === 2 ? 'CRITICAL' : 
                           (maxSeverity === 1 ? (seStrategicCount > 0 ? 'STRATEGIC' : 'REGIONAL') : 'NOMINAL');

  const tier1Items = itemProfiles.filter(i => i.risk_profile?.eu_compliance?.status === 'Action Required');
  const tier2Items = itemProfiles.filter(i => i.risk_profile?.se_strategic_warning?.is_pri_risk);
  const tier3Items = itemProfiles.filter(i => i.risk_profile?.us_market_readiness?.is_prop65);

  let verdictHeadline = 'BOM Safe: No Chemical Compliance Barriers Detected';
  const actionPlan = [];

  if (maxSeverity === 2) {
    verdictHeadline = `CRITICAL: ${euViolationsCount} Chemical Prohibitions Detected for EU Market`;
    actionPlan.push('Halt EU market shipment or implement immediate substitution / safety warnings.');
  }
  if (seStrategicCount > 0) {
    actionPlan.push(`Horizon Watch: ${seStrategicCount} substance(s) prioritized for Swedish KemI PRIO phase-out (18-24 month substitute research recommended).`);
  }
  if (usProp65Count > 0) {
    actionPlan.push(`US Market Readiness: ${usProp65Count} substance(s) require Proposition 65 warning labels for California export.`);
  }
  if (actionPlan.length === 0) {
    actionPlan.push('All components satisfy EU, Swedish, and US regulatory chemical limits.');
  }

  return {
    overall_severity: maxSeverity,
    overall_alert_level: overallAlertLevel,
    bom_risk_score: maxSeverity,
    bom_alert_level: overallAlertLevel,
    has_legal_violations: euViolationsCount > 0,
    has_strategic_warnings: seStrategicCount > 0,
    has_regional_disclosures: usProp65Count > 0,
    verdict_headline: verdictHeadline,
    action_plan: actionPlan,
    total_components: substances.length,
    tier_breakdown: {
      tier_1_compliance_gate: tier1Items,
      tier_2_horizon_watch: tier2Items,
      tier_3_export_expansion: tier3Items
    },
    regional_summary: {
      eu_compliance_gate: {
        violations_detected: euViolationsCount,
        status: euViolationsCount > 0 ? 'CRITICAL_LEGAL_RISK' : 'COMPLIANT',
        action_required: euViolationsCount > 0
      },
      se_horizon_watch: {
        phase_out_candidates: seStrategicCount,
        status: seStrategicCount > 0 ? 'STRATEGIC_ACTION_RECOMMENDED' : 'CLEAR',
        recommendation: seStrategicCount > 0 ? 'Initiate 18-24 month substitution research for targeted chemicals.' : 'No strategic phase-out flags.'
      },
      us_market_readiness: {
        prop65_labels_needed: usProp65Count,
        status: usProp65Count > 0 ? 'EXPORT_LABELING_MANDATORY' : 'READY',
        warning_required: usProp65Count > 0
      }
    },
    items: itemProfiles
  };
}

module.exports = {
  generateRiskProfile,
  evaluateBomRiskProfile,
  KNOWN_PROP65_CAS
};
