/**
 * whatt.io Model Context Protocol (MCP) Server
 * Exposes standardized tools for LLM agents (Claude, Gemini, Antigravity)
 * to interact with the Substances of Concern (SoC) database.
 */

const {
  searchSubstances,
  getSubstance,
  checkCompliance,
  getStatistics,
  getProduct,
  getAllProducts,
  associateSocsToProduct,
  getProductsBySubstance
} = require('../db/database');

const { enrichSubstance } = require('../services/enrichment_engine');
const {
  exportCirpassJsonLd,
  exportWhattioDppV2,
  exportScipPayload
} = require('../services/dpp_exporter');

const { generateRiskProfile, evaluateBomRiskProfile } = require('../services/risk_shield');


const MCP_TOOLS = [
  {
    name: 'soc_search',
    description: 'Search the open Substances of Concern (SoC) database by chemical name, CAS Registry Number, EC number, or molecular formula. Supports Project: SOC-Shield 3-Lens filtering (standard EU legal risk, development horizon watch, global export US expansion) and severity level.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Chemical name, CAS RN (e.g. 71-43-2), EC number, or formula (e.g. C6H6)' },
        category: {
          type: 'string',
          enum: ['ALL', 'SVHC', 'CMR_1A_1B', 'ENDOCRINE_DISRUPTOR', 'PFAS_FOREVER_CHEMICAL', 'HEAVY_METAL', 'VOC', 'PBT_vPvB', 'ECOTOXIC_AQUATIC'],
          description: 'Filter by specific hazard or concern category'
        },
        lens: {
          type: 'string',
          enum: ['all', 'standard', 'development', 'export'],
          description: 'SOC-Shield lens: "standard" (EU legal violations only), "development" (EU + Sweden PRIO horizon warnings), "export" (EU + Sweden + USA Prop 65)'
        },
        severity: {
          type: 'number',
          enum: [0, 1, 2],
          description: 'Severity score: 0 (Safe/Nominal), 1 (Strategic or Regional Risk), 2 (EU Legal Risk)'
        },
        limit: { type: 'number', description: 'Maximum number of results to return (default 10)' }
      },
      required: ['query']
    }
  },
  {
    name: 'soc_shield_risk_profile',
    description: 'Retrieve the Project: SOC-Shield Multi-Regional Chemical Risk Profile for a substance. Returns Tier 1 EU Compliance Gate (SVHC/RoHS/POPs), Tier 2 Sweden KemI PRIO Horizon Watch (pre-emptive 18-24 mo phase-out warning), and Tier 3 USA Market Readiness (California Prop 65 / TSCA labeling requirement).',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'Chemical CAS Registry Number (e.g. "80-05-7", "117-81-7"), EC number, or substance ID' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_get_substance',
    description: 'Retrieve the complete standardized dossier for a substance of concern including chemical identifiers, GHS classifications, regulatory listings (SVHC, RoHS, POPs), SOC-Shield multi-regional risk profile, toxicology (HSDB), ecotoxicology (EPA ECOTOX), and safety procedures.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'CAS Registry Number (e.g. 117-81-7), EC number, or substance ID' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_check_compliance',
    description: 'Perform an instant multi-database regulatory compliance audit for a Bill of Materials (BOM) or list of chemical CAS numbers against EU REACH SVHC, Annex XIV, Annex XVII, RoHS, POPs, Swedish KemI PRIO, and California Prop 65. Returns multi-regional SOC-Shield BOM risk evaluation, severity score, and action plan.',
    inputSchema: {
      type: 'object',
      properties: {
        substances: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of CAS numbers to audit, e.g. ["71-43-2", "80-05-7", "117-81-7"]'
        }
      },
      required: ['substances']
    }
  },
  {
    name: 'soc_enrich_substance',
    description: 'Fetch and harmonize data on-the-fly for any chemical or substance not yet in the local database by querying PubChem, HSDB, ECHA, and EPA CompTox.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'CAS Registry Number or chemical name to fetch and ingest live' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_get_substitution',
    description: 'Retrieve substitution guidance and recommended safer green chemistry alternatives for a substance of concern based on Swedish KemI PRIO and RISCTOX substitution criteria.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'CAS Registry Number or substance ID' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_query_ecotoxicity',
    description: 'Look up aquatic and terrestrial ecotoxicity benchmarks (fish 96h LC50, daphnia 48h EC50, bioaccumulation BCF, and persistence half-life) from EPA ECOTOX and CompTox.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'CAS Registry Number or chemical name' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_get_cirpass_dpp',
    description: 'Retrieve the CIRPASS-2 and EU Ecodesign for Sustainable Products Regulation (ESPR Article 7 & Article 2(28)) Digital Product Passport compliant data payload for any substance of concern.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'CAS Registry Number (e.g. 335-67-1, 117-81-7) or chemical name' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_builder_associate_product',
    description: 'Map and bind a selection of Substances of Concern (SoC) with their component locations and concentrations to a DPP Product URI (post-delivery injection if the manufacturer omitted chemical disclosure). Returns full CIRPASS-2 compliant JSON-LD.',
    inputSchema: {
      type: 'object',
      properties: {
        product_uri: { type: 'string', description: 'Target Digital Product Passport (DPP) URI, e.g. "https://dpp.example.org/p/jacket-pro-x"' },
        product_name: { type: 'string', description: 'Human-readable product name' },
        gtin: { type: 'string', description: 'Global Trade Item Number (EAN/UPC bar code), optional' },
        brand_name: { type: 'string', description: 'Brand or trademark name' },
        product_category: { type: 'string', description: 'Industry category, e.g. Textiles, Electronics, Batteries, Construction' },
        items: {
          type: 'array',
          description: 'List of substance components to inject',
          items: {
            type: 'object',
            properties: {
              cas: { type: 'string', description: 'Chemical CAS Registry Number, e.g. "335-67-1"' },
              component_name: { type: 'string', description: 'Component location, e.g. "Waterproof outer membrane"' },
              material_type: { type: 'string', description: 'Carrier material, e.g. "Fluoropolymer ePTFE"' },
              concentration_w_w: { type: 'number', description: 'Concentration in % weight-by-weight, e.g. 0.05' },
              detection_method: { type: 'string', description: 'Detection basis, e.g. "GC-MS Lab Test", "Supplier Declaration"' }
            },
            required: ['cas', 'component_name', 'concentration_w_w']
          }
        }
      },
      required: ['product_uri', 'items']
    }
  },
  {
    name: 'soc_get_products_by_substance',
    description: 'Reverse lookup: Discover all registered DPP products in the circular ecosystem that contain a specific Substance of Concern (by CAS RN or chemical name), including component locations and concentrations.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'CAS Registry Number (e.g. 335-67-1) or chemical name' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_get_product_dpp_passport',
    description: 'Retrieve the complete CIRPASS-2 and whatt.io chemical safety passport for a product URI or ID, including all declared SoCs, compliance verdicts, and circular dismantling instructions.',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'DPP Product URI (e.g. "https://dpp.example.org/p/outdoor-expedition-parka-gtx") or Product ID' }
      },
      required: ['identifier']
    }
  },
  {
    name: 'soc_export_dpp_payload',
    description: 'Export a product chemical safety passport into developer-ready formats: "cirpass" (JSON-LD), "whattio" (DPP v2 JSON), or "scip" (ECHA SCIP payload).',
    inputSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'DPP Product URI or ID' },
        format: { type: 'string', enum: ['cirpass', 'whattio', 'scip'], description: 'Desired export format' }
      },
      required: ['identifier', 'format']
    }
  }
];

// Execute MCP Tool Calls
async function executeTool(name, args = {}) {
  switch (name) {
    case 'soc_search': {
      const results = searchSubstances({
        query: args.query,
        category: args.category || 'ALL',
        lens: args.lens || 'all',
        severity: args.severity !== undefined ? args.severity : null,
        limit: Math.min(args.limit || 10, 50)
      });
      return {
        total_found: results.total,
        returned: results.items.length,
        lens_applied: args.lens || 'all',
        items: results.items.map(s => ({
          cas_number: s.identifiers.cas_number,
          ec_number: s.identifiers.ec_number,
          preferred_name: s.identifiers.preferred_name,
          formula: s.identifiers.molecular_formula,
          categories: s.concern_categories,
          is_svhc: s.regulatory_status?.echa_svhc?.is_listed,
          prio_level: s.prio_status?.priority_level,
          signal_word: s.ghs_classification?.signal_word,
          severity_score: s.severity_score !== undefined ? s.severity_score : (s.risk_profile?.severity_score || 0),
          alert_level: s.alert_level || s.risk_profile?.alert_level || 'NOMINAL',
          risk_profile: s.risk_profile || null
        }))
      };
    }

    case 'soc_get_substance': {
      let substance = getSubstance(args.identifier);
      if (!substance) {
        // Auto-enrich if not present
        try {
          const enriched = await enrichSubstance(args.identifier);
          substance = enriched.substance;
        } catch {
          return { error: `Substance '${args.identifier}' not found in database or open chemical registries.` };
        }
      }
      return substance;
    }

    case 'soc_shield_risk_profile': {
      let substance = getSubstance(args.identifier);
      if (!substance) {
        try {
          const enriched = await enrichSubstance(args.identifier);
          substance = enriched.substance;
        } catch {
          return { error: `Substance '${args.identifier}' not found in database or open chemical registries.` };
        }
      }

      const riskProfile = substance.risk_profile || generateRiskProfile(substance);
      let actionRecommendation = 'Compliant. No critical regulatory blocks detected.';
      if (riskProfile.severity_score === 2) {
        actionRecommendation = 'CRITICAL LEGAL RISK: Prohibited or restricted in the EU (REACH SVHC / RoHS / POPs). Immediate substitution or mandatory safety disclosure required in the Digital Product Passport.';
      } else if (riskProfile.alert_level === 'STRATEGIC') {
        actionRecommendation = 'STRATEGIC HORIZON WARNING: Targeted for pre-emptive phase-out under Swedish KemI PRIO. We recommend beginning the search for a greener substitute within the next 18-24 months.';
      } else if (riskProfile.alert_level === 'REGIONAL') {
        actionRecommendation = 'REGIONAL EXPORT DISCLOSURE: Requires specific Proposition 65 warning labels for California / US market access.';
      }

      return {
        substance_id: substance.id,
        cas_number: substance.identifiers.cas_number,
        chemical_name: substance.identifiers.preferred_name,
        severity_score: riskProfile.severity_score,
        alert_level: riskProfile.alert_level,
        risk_profile: {
          eu_compliance: riskProfile.eu_compliance,
          se_strategic_warning: riskProfile.se_strategic_warning,
          us_market_readiness: riskProfile.us_market_readiness
        },
        action_recommendation: actionRecommendation,
        substance_dossier_url: `${(process.env.PUBLIC_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '')}/?cas=${encodeURIComponent(substance.identifiers.cas_number)}`
      };
    }

    case 'soc_check_compliance': {
      const results = checkCompliance(args.substances || []);
      const violations = results.filter(r => r.found && !r.is_compliant);
      const foundSubstances = [];
      for (const r of results) {
        if (r.found) {
          const sub = getSubstance(r.cas_number);
          if (sub) foundSubstances.push(sub);
        }
      }
      const multiRegionalRisk = evaluateBomRiskProfile(foundSubstances);

      return {
        total_queried: results.length,
        compliant_count: results.filter(r => r.found && r.is_compliant).length,
        restricted_count: violations.length,
        unknown_count: results.filter(r => !r.found).length,
        overall_verdict: violations.length > 0 ? 'RESTRICTED_SUBSTANCES_PRESENT' : 'COMPLIANT',
        soc_shield_bom_risk: {
          overall_severity: multiRegionalRisk.overall_severity,
          overall_alert_level: multiRegionalRisk.overall_alert_level,
          has_legal_violations: multiRegionalRisk.has_legal_violations,
          has_strategic_warnings: multiRegionalRisk.has_strategic_warnings,
          has_regional_disclosures: multiRegionalRisk.has_regional_disclosures,
          verdict_headline: multiRegionalRisk.verdict_headline,
          action_plan: multiRegionalRisk.action_plan
        },
        multi_regional_breakdown: multiRegionalRisk.tier_breakdown,
        audit_details: results
      };
    }

    case 'soc_enrich_substance': {
      const result = await enrichSubstance(args.identifier);
      return {
        status: 'success',
        source: result.source,
        preferred_name: result.substance.identifiers.preferred_name,
        cas_number: result.substance.identifiers.cas_number,
        categories: result.substance.concern_categories,
        prio_level: result.substance.prio_status?.priority_level,
        dossier: result.substance
      };
    }

    case 'soc_get_substitution': {
      const substance = getSubstance(args.identifier);
      if (!substance) {
        return { error: `Substance '${args.identifier}' not found. Please enrich first.` };
      }
      return {
        preferred_name: substance.identifiers.preferred_name,
        cas_number: substance.identifiers.cas_number,
        prio_level: substance.prio_status?.priority_level,
        hazard_driver: substance.substitution?.hazard_driver || substance.prio_status?.criteria_triggered?.join(', '),
        functional_uses: substance.substitution?.functional_uses || [],
        safer_alternatives: substance.substitution?.safer_alternatives || [
          {
            chemical_class: 'Non-hazardous functional substitutes',
            examples: ['Bio-based alternatives or halogen-free chemistries'],
            benefit: 'Eliminates SVHC / PRIO phase-out criteria exposure.'
          }
        ]
      };
    }

    case 'soc_query_ecotoxicity': {
      const substance = getSubstance(args.identifier);
      if (!substance) {
        return { error: `Substance '${args.identifier}' not found.` };
      }
      return {
        preferred_name: substance.identifiers.preferred_name,
        cas_number: substance.identifiers.cas_number,
        ecotoxicity: substance.ecotoxicology,
        is_pbt: substance.ecotoxicology?.pbt_classification?.is_pbt,
        is_vpvb: substance.ecotoxicology?.pbt_classification?.is_vpvb,
        is_pmt: substance.ecotoxicology?.pbt_classification?.is_pmt
      };
    }

    case 'soc_get_cirpass_dpp': {
      let substance = getSubstance(args.identifier);
      if (!substance) {
        try {
          const enriched = await enrichSubstance(args.identifier);
          substance = enriched.substance;
        } catch {
          return { error: `Substance '${args.identifier}' not found.` };
        }
      }
      return {
        standard: 'CIRPASS-2 / ESPR Article 7 Core Ontology (CO)',
        preferred_name: substance.identifiers.preferred_name,
        cas_number: substance.identifiers.cas_number,
        ec_number: substance.identifiers.ec_number,
        espr_category: substance.cirpass_dpp?.espr_category,
        legal_basis: substance.cirpass_dpp?.legal_basis,
        reporting_threshold: substance.cirpass_dpp?.reporting_threshold,
        typical_product_locations: substance.cirpass_dpp?.typical_product_locations,
        recycling_impact: substance.cirpass_dpp?.recycling_impact,
        dismantling_required: substance.cirpass_dpp?.dismantling_required,
        dismantling_instructions: substance.cirpass_dpp?.dismantling_instructions,
        cirpass_jsonld_dpp_payload: substance.cirpass_dpp?.cirpass_jsonld_fragment
      };
    }

    case 'soc_builder_associate_product': {
      const { product_uri, product_name, gtin, brand_name, product_category, items } = args;
      if (!product_uri || !Array.isArray(items)) {
        return { error: 'product_uri and items array are required.' };
      }
      const updatedProduct = associateSocsToProduct({
        product_uri,
        product_name,
        gtin,
        brand_name,
        product_category,
        items
      });
      return {
        success: true,
        message: `Successfully mapped ${items.length} SoC(s) to '${product_uri}'.`,
        product: updatedProduct,
        cirpass_jsonld: exportCirpassJsonLd(updatedProduct)
      };
    }

    case 'soc_get_products_by_substance': {
      const substance = getSubstance(args.identifier);
      const products = getProductsBySubstance(args.identifier);
      return {
        substance_cas: substance?.identifiers?.cas_number || args.identifier,
        preferred_name: substance?.identifiers?.preferred_name || 'Substance',
        total_products_containing_soc: products.length,
        products
      };
    }

    case 'soc_get_product_dpp_passport': {
      const product = getProduct(args.identifier);
      if (!product) {
        return { error: `Product '${args.identifier}' not found in registry.` };
      }
      return {
        product_profile: {
          product_uri: product.product_uri,
          product_name: product.product_name,
          gtin: product.gtin,
          category: product.product_category,
          compliance_verdict: product.compliance_verdict,
          total_socs_declared: product.total_socs
        },
        declared_substances: product.substances,
        cirpass_jsonld_fragment: exportCirpassJsonLd(product),
        whattio_dpp_v2: exportWhattioDppV2(product)
      };
    }

    case 'soc_export_dpp_payload': {
      const product = getProduct(args.identifier);
      if (!product) {
        return { error: `Product '${args.identifier}' not found.` };
      }
      const fmt = (args.format || 'cirpass').toLowerCase();
      if (fmt === 'cirpass') {
        return exportCirpassJsonLd(product);
      } else if (fmt === 'whattio') {
        return exportWhattioDppV2(product);
      } else if (fmt === 'scip') {
        return exportScipPayload(product);
      }
      return { error: `Unsupported format: ${args.format}` };
    }

    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}

// Handle JSON-RPC 2.0 requests
async function handleMcpRequest(body) {
  if (!body || typeof body !== 'object') {
    return { jsonrpc: '2.0', error: { code: -32600, message: 'Invalid Request' }, id: null };
  }

  const { method, params, id } = body;

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        result: {
          protocolVersion: params?.protocolVersion || '2025-11-05',
          serverInfo: {
            name: 'whattio-soc-shield',
            version: '1.0.0',
            vendor: 'whatt.io',
            legal_notice: "SoC-Shield is provided 'as-is' as an open-source aggregation service without warranty. Independent verification against official regulatory texts is required.",
            disclaimer_url: `${(process.env.PUBLIC_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '')}/legal`
          },
          capabilities: {
            tools: {}
          }
        },
        id
      };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        result: {
          tools: MCP_TOOLS
        },
        id
      };

    case 'tools/call':
      if (!params || !params.name) {
        return {
          jsonrpc: '2.0',
          error: { code: -32602, message: 'Missing tool name in params' },
          id
        };
      }
      try {
        const rawResult = await executeTool(params.name, params.arguments || {});
        let result = rawResult;
        if (result && typeof result === 'object' && !result.legal_notice) {
          result = {
            ...result,
            legal_notice: "Served 'as-is' as an open technical conduit without warranty. Regulatory filings require independent verification against primary source documents.",
            disclaimer_url: `${(process.env.PUBLIC_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '')}/legal`
          };
        }
        return {
          jsonrpc: '2.0',
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result, null, 2)
              }
            ]
          },
          id
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          error: { code: -32000, message: err.message },
          id
        };
      }

    default:
      return {
        jsonrpc: '2.0',
        error: { code: -32601, message: `Method '${method}' not found` },
        id
      };
  }
}

module.exports = {
  MCP_TOOLS,
  handleMcpRequest,
  executeTool
};
