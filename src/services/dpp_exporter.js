/**
 * whatt.io DPP Exporter Service
 * Transforms product chemical compositions and Substances of Concern (SoC)
 * into standard DPP formats for developers:
 * 1. CIRPASS-2 Core Ontology (JSON-LD)
 * 2. whatt.io DPP v2 JSON Schema
 * 3. ECHA SCIP Notification Payload (WFD Article 9)
 */

const crypto = require('crypto');

/**
 * Deterministic canonical JSON serialization + SHA-256 integrity proof.
 */
function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalStringify).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}';
}

function computeIntegrityProof(payloadForHash) {
  const canonical = canonicalStringify(payloadForHash);
  const digest = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
  return {
    algorithm: 'SHA-256',
    canonicalization: 'sorted-keys-json-v1',
    digest: `sha256:${digest}`
  };
}

/**
 * Format 1: CIRPASS-2 Core Ontology (JSON-LD)
 */
function exportCirpassJsonLd(product) {
  if (!product) return null;

  const socItems = (product.substances || []).map(s => ({
    '@type': 'cirpass:SubstanceOfConcernDeclaration',
    'cirpass:substance': {
      '@type': 'cirpass:SubstanceOfConcern',
      'cirpass:preferredName': s.preferred_name,
      'cirpass:casNumber': s.cas_number,
      'cirpass:ecNumber': s.ec_number || null,
      'cirpass:molecularFormula': s.formula || null,
      'cirpass:esprCategory': s.cirpass_dpp?.espr_category || 'CLP_HARMONISED_HAZARD',
      'cirpass:legalBasis': s.cirpass_dpp?.legal_basis || 'Regulation (EC) 1907/2006'
    },
    'cirpass:componentName': s.component_name,
    'cirpass:materialType': s.material_type,
    'cirpass:concentrationWeightByWeight': s.concentration_w_w,
    'cirpass:concentrationUnit': '% w/w',
    'cirpass:detectionMethod': s.detection_method,
    'cirpass:thresholdExceeded': s.threshold_exceeded,
    'cirpass:recyclingImpact': s.cirpass_dpp?.recycling_impact || 'NEUTRAL',
    'cirpass:dismantlingRequired': s.cirpass_dpp?.dismantling_required || false,
    'cirpass:dismantlingInstructions': s.cirpass_dpp?.dismantling_instructions || 'Standard processing'
  }));

  const body = {
    '@context': {
      'cirpass': 'https://data.cirpass2.eu/ontology/core#',
      'espr': 'https://data.europa.eu/r5r/espr#',
      'dpp': 'https://ontology.whattio.me/dpp/v1#',
      'rdfs': 'http://www.w3.org/2000/01/rdf-schema#'
    },
    '@id': product.product_uri,
    '@type': 'cirpass:DigitalProductPassport',
    'cirpass:productName': product.product_name,
    'cirpass:globalTradeItemNumber': product.gtin || null,
    'cirpass:brand': product.brand_name || null,
    'cirpass:productCategory': product.product_category || 'General',
    'cirpass:manufacturer': product.manufacturer || null,
    'cirpass:batchOrSerialNumber': product.batch_or_serial || null,
    'cirpass:dppComplianceVerdict': product.compliance_verdict,
    'cirpass:hasSubstancesOfConcern': socItems.length > 0,
    'cirpass:substanceOfConcernDeclarations': socItems
  };

  const proof = computeIntegrityProof(body);

  return {
    ...body,
    'cirpass:integrityProof': proof,
    'cirpass:passportGeneratedAt': new Date().toISOString()
  };
}

/**
 * Format 2: whatt.io DPP v2 JSON Schema
 */
function exportWhattioDppV2(product) {
  if (!product) return null;

  const requiresDismantling = (product.substances || []).some(s => s.cirpass_dpp?.dismantling_required);
  const svhcCount = (product.substances || []).filter(s => s.is_svhc).length;
  const pfasCount = (product.substances || []).filter(s => s.is_pfas).length;

  const corePayload = {
    schema_version: '2.4.0',
    dpp_standard: 'whatt.io DPP Engine v2 (ESPR Tier 1)',
    product_identifier: {
      uri: product.product_uri,
      gtin: product.gtin,
      serial_or_batch: product.batch_or_serial
    },
    product_profile: {
      name: product.product_name,
      brand: product.brand_name,
      category: product.product_category,
      manufacturer: product.manufacturer
    },
    chemical_compliance_audit: {
      verdict: product.compliance_verdict,
      total_soc_count: (product.substances || []).length,
      svhc_candidate_count: svhcCount,
      pfas_forever_chemicals_count: pfasCount,
      requires_scip_notification: (product.substances || []).some(s => s.is_svhc && s.threshold_exceeded),
      mandatory_dismantling: requiresDismantling
    },
    substances_of_concern: (product.substances || []).map(s => ({
      cas_rn: s.cas_number,
      ec_number: s.ec_number,
      substance_name: s.preferred_name,
      component_location: s.component_name,
      material_carrier: s.material_type,
      concentration_pct: s.concentration_w_w,
      exceeds_0_1_pct_threshold: s.threshold_exceeded,
      espr_hazard_category: s.cirpass_dpp?.espr_category || 'CLP_HAZARD',
      recycling_impact: s.cirpass_dpp?.recycling_impact || 'NEUTRAL',
      safe_dismantling_instructions: s.cirpass_dpp?.dismantling_instructions || 'N/A'
    })),
    circularity_directives: {
      end_of_life_route: requiresDismantling ? 'MANDATORY_SELECTIVE_TREATMENT' : 'STANDARD_MECHANICAL_RECYCLING',
      sorting_instructions: requiresDismantling
        ? 'Dismantle components containing identified SVHCs/POPs prior to bulk material recycling shredder.'
        : 'Recycle through standard regional circular stream.'
    }
  };

  return {
    ...corePayload,
    integrity_proof: computeIntegrityProof(corePayload),
    provenance: {
      source: 'whatt.io SoC-Shield Open Intelligence Registry',
      timestamp: new Date().toISOString()
    }
  };
}

/**
 * Format 3: ECHA SCIP Notification Payload (Waste Framework Directive)
 */
function exportScipPayload(product) {
  if (!product) return null;

  const scipArticles = (product.substances || [])
    .filter(s => s.is_svhc && s.threshold_exceeded)
    .map(s => ({
      articleName: s.component_name,
      primaryArticleIdentifierType: 'OTHER',
      primaryArticleIdentifierValue: `${product.gtin || 'PROD'}-${s.cas_number}`,
      materialCategory: s.material_type || 'Unknown',
      substance: {
        substanceName: s.preferred_name,
        referenceList: 'Candidate List of Substances of Very High Concern (SVHC)',
        identifier: s.cas_number,
        ecNumber: s.ec_number,
        concentrationRange: s.concentration_w_w > 10 ? 'GREATER_THAN_10_PERCENT' : (s.concentration_w_w > 1 ? 'BETWEEN_1_AND_10_PERCENT' : 'BETWEEN_0_1_AND_1_PERCENT')
      },
      safeUseInstructions: s.cirpass_dpp?.dismantling_instructions || 'Wear protective gloves; segregate at end-of-life.'
    }));

  const payload = {
    scipDossierHeader: {
      submittingEntity: product.manufacturer || product.brand_name || 'DPP Issuer',
      dossierType: 'SCIP_ARTICLE_NOTIFICATION',
      regulatoryFramework: 'EU Waste Framework Directive 2008/98/EC Art 9(1)(i)'
    },
    topLevelArticle: {
      articleName: product.product_name,
      primaryArticleIdentifier: product.product_uri,
      gtin: product.gtin,
      isComplexObject: true,
      hasArticlesWithCandidateListSubstances: scipArticles.length > 0,
      candidateArticles: scipArticles
    }
  };

  return {
    ...payload,
    scipDossierHeader: {
      ...payload.scipDossierHeader,
      submissionTimestamp: new Date().toISOString()
    },
    integrityProof: computeIntegrityProof(payload)
  };
}

module.exports = {
  computeIntegrityProof,
  exportCirpassJsonLd,
  exportWhattioDppV2,
  exportScipPayload
};
