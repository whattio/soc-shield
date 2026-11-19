/**
 * CIRPASS-2 & ESPR Substances of Concern (SoC) Mapping Engine
 * Aligns chemical safety records with the EU Ecodesign for Sustainable Products Regulation
 * (ESPR Article 2(28) and Article 7) and CIRPASS-2 Digital Product Passport (DPP) Core Ontology.
 */

function generateCirpassSocMapping(substance) {
  const cas = substance.identifiers.cas_number;
  const name = substance.identifiers.preferred_name;
  const ec = substance.identifiers.ec_number;
  const formula = substance.identifiers.molecular_formula;
  const categories = substance.concern_categories || [];
  const isSvhc = !!substance.regulatory_status?.echa_svhc?.is_listed;
  const isPop = !!substance.regulatory_status?.stockholm_pop?.is_listed;
  const isRohs = !!substance.regulatory_status?.rohs_restricted?.is_restricted;
  const isPfas = categories.includes('PFAS_FOREVER_CHEMICAL');
  const isMetal = categories.includes('HEAVY_METAL');
  const isEd = categories.includes('ENDOCRINE_DISRUPTOR');

  // 1. Determine ESPR Article 2(28) Category
  let esprCategory = 'CLP_HARMONISED_HAZARD';
  let legalBasis = 'ESPR Article 2(28)(a) / CLP Regulation (EC) 1272/2008';
  let threshold = '0.1% w/w (1,000 mg/kg) under REACH Art 33 & ESPR Art 7';

  if (isPop) {
    esprCategory = 'STOCKHOLM_POP_ANNEX';
    legalBasis = `Regulation (EU) 2019/1021 on POPs & ESPR Article 2(28)(b)`;
    threshold = isPfas ? '25 ppb (0.025 mg/kg) under REACH Annex XVII / POPs' : '0.1% w/w';
  } else if (isSvhc) {
    esprCategory = 'REACH_SVHC_ARTICLE_57';
    legalBasis = `REACH Regulation (EC) 1907/2006 Article 57 & ESPR Article 2(28)(a)`;
  }

  if (isRohs && cas === '7440-43-9') {
    threshold = '0.01% w/w (100 mg/kg) under RoHS Directive 2011/65/EU';
  }

  // 2. Circularity & Recycling Impact (ESPR Article 7(5)(a))
  let recyclingImpact = 'CONTAMINATES_RECYCLED_FRACTION';
  let dismantlingRequired = false;
  let dismantlingInstructions = 'Handle in accordance with WEEE / standard industrial waste protocols.';
  let typicalLocations = ['Functional additives', 'Coatings'];

  if (isPfas) {
    recyclingImpact = 'CONTAMINATES_RECYCLED_FRACTION';
    dismantlingRequired = true;
    typicalLocations = ['Waterproof outer membranes', 'Fluoropolymer gaskets', 'Stain-repellent textile finishes'];
    dismantlingInstructions = 'Dismantle and segregate fluorinated textiles and fluoropolymer components prior to mechanical shredding. Thermal destruction in BAT high-temperature incineration required to prevent circular melt contamination.';
  } else if (categories.includes('CMR_1A_1B') && substance.substitution?.functional_uses?.includes('Plasticizer in PVC')) {
    recyclingImpact = 'CONTAMINATES_RECYCLED_FRACTION';
    dismantlingRequired = true;
    typicalLocations = ['Flexible PVC cable insulation', 'Gaskets', 'Synthetic leather', 'Medical tubing'];
    dismantlingInstructions = 'Isolate flexible PVC fraction containing ortho-phthalates. Do not blend with virgin or food-contact circular polymer streams to prevent endocrine-disrupting reprotoxic migration.';
  } else if (isMetal) {
    recyclingImpact = 'REQUIRES_SPECIALIZED_EXTRACTION';
    dismantlingRequired = true;
    typicalLocations = ['Electronic circuit boards (solder joints)', 'Battery anodes/cathodes', 'Galvanic corrosion coatings'];
    dismantlingInstructions = 'Mandatory selective treatment under EU WEEE Directive 2012/19/EU Annex VII. Extract batteries, printed circuit boards, and lead/cadmium components before shredding.';
  } else if (categories.includes('PBT_vPvB')) {
    recyclingImpact = 'HINDERS_MECHANICAL_RECYCLING';
    dismantlingRequired = true;
    typicalLocations = ['Flame-retarded plastic enclosures (ABS, HIPS)', 'Expanded polystyrene insulation'];
    dismantlingInstructions = 'Segregate plastics containing brominated flame retardants under WEEE Annex VII. Prohibited from mechanical recycling under Stockholm Convention POP restrictions.';
  } else if (categories.includes('VOC')) {
    recyclingImpact = 'NEUTRAL';
    dismantlingRequired = false;
    typicalLocations = ['Solvent carriers in paints and adhesives'];
    dismantlingInstructions = 'Ensure adequate ventilation during manual disassembly; fugitive VOC capture recommended.';
  }

  // 3. CIRPASS-2 JSON-LD DPP Payload Fragment
  const cirpassJsonld = {
    "@context": {
      "cirpass": "https://data.cirpass2.eu/ontology/core#",
      "dpp": "https://ontology.whattio.me/dpp/v1#",
      "espr": "https://data.europa.eu/r5r/espr#",
      "rdfs": "http://www.w3.org/2000/01/rdf-schema#"
    },
    "@type": "cirpass:SubstanceOfConcern",
    "cirpass:substanceName": name,
    "cirpass:casNumber": cas,
    "cirpass:ecNumber": ec || null,
    "cirpass:chemicalFormula": formula || null,
    "cirpass:esprCategory": esprCategory,
    "cirpass:legalBasis": legalBasis,
    "cirpass:reportingThreshold": threshold,
    "cirpass:typicalProductLocations": typicalLocations,
    "cirpass:recyclingImpact": recyclingImpact,
    "cirpass:dismantlingRequired": dismantlingRequired,
    "cirpass:dismantlingInstructions": dismantlingInstructions,
    "cirpass:scipCandidate": isSvhc,
    "cirpass:prioLevel": substance.prio_status?.priority_level || 'None'
  };

  return {
    espr_category: esprCategory,
    legal_basis: legalBasis,
    reporting_threshold: threshold,
    typical_product_locations: typicalLocations,
    recycling_impact: recyclingImpact,
    dismantling_required: dismantlingRequired,
    dismantling_instructions: dismantlingInstructions,
    scip_candidate: isSvhc,
    cirpass_jsonld_fragment: cirpassJsonld
  };
}

module.exports = {
  generateCirpassSocMapping
};
