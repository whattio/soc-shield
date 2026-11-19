/**
 * whatt.io Substances of Concern (SoC) Canonical Types
 * Standardized schema integrating ECHA, PRIO, HSDB, EPA CompTox, EPA ECOTOX, RISCTOX.
 */

export interface ChemicalIdentifiers {
  cas_number: string;
  ec_number?: string;
  preferred_name: string;
  iupac_name?: string;
  synonyms: string[];
  molecular_formula?: string;
  molecular_weight?: number;
  canonical_smiles?: string;
  inchikey?: string;
  pubchem_cid?: number;
  dtxsid?: string;
  structure_2d_url?: string;
}

export type ConcernCategory =
  | 'SVHC'
  | 'CMR_1A_1B'
  | 'ENDOCRINE_DISRUPTOR'
  | 'NEUROTOXICANT'
  | 'PBT_vPvB'
  | 'PMT_vPvM'
  | 'PFAS_FOREVER_CHEMICAL'
  | 'SENSITIZER_RESPIRATORY'
  | 'HEAVY_METAL'
  | 'VOC'
  | 'ECOTOXIC_AQUATIC';

export interface HazardStatement {
  code: string;
  text: string;
  hazard_class?: string;
}

export interface PrecautionaryStatement {
  code: string;
  text: string;
}

export interface GHSClassification {
  signal_word: 'Danger' | 'Warning' | 'None';
  pictograms: {
    code: string; // e.g. GHS02, GHS08
    name: string;
    svg_url?: string;
  }[];
  hazard_statements: HazardStatement[];
  precautionary_statements: PrecautionaryStatement[];
}

export interface RegulatoryStatus {
  echa_svhc: {
    is_listed: boolean;
    reason?: string;
    inclusion_date?: string;
  };
  reach_annex_xiv: {
    is_listed: boolean;
    sunset_date?: string;
  };
  reach_annex_xvii: {
    is_restricted: boolean;
    condition_summary?: string;
  };
  rohs_restricted: {
    is_restricted: boolean;
    threshold?: string;
  };
  stockholm_pop: {
    is_listed: boolean;
    annex?: 'A' | 'B' | 'C';
  };
  us_tsca: {
    active: boolean;
    section_5_snur: boolean;
    section_6_risk: boolean;
  };
  california_prop65: {
    is_listed: boolean;
    toxicity_type?: string;
  };
}

export interface PrioStatus {
  priority_level: 'Phase-out' | 'Priority risk-reduction' | 'None';
  criteria_triggered: string[];
  action_recommendation: string;
}

export interface ToxicologyProfile {
  acute_toxicity: {
    oral_ld50?: string;
    dermal_ld50?: string;
    inhalation_lc50?: string;
  };
  carcinogenicity: {
    iarc_group?: string;
    ntp_status?: string;
    epa_class?: string;
    is_carcinogenic: boolean;
  };
  mutagenicity: {
    is_mutagenic: boolean;
    details?: string;
  };
  reproductive_toxicity: {
    is_toxic: boolean;
    details?: string;
  };
  endocrine_disruption: {
    is_disruptor: boolean;
    mechanism?: string;
    receptor_targets?: string[];
  };
  neurotoxicity: {
    is_neurotoxic: boolean;
    symptoms?: string;
  };
  occupational_exposure_limits: {
    osha_pel?: string;
    niosh_rel?: string;
    acgih_tlv?: string;
    eu_oel?: string;
  };
}

export interface EcotoxicologyProfile {
  aquatic_toxicity: {
    fish_96h_lc50?: string;
    daphnia_48h_ec50?: string;
    algae_72h_ec50?: string;
  };
  bioaccumulation: {
    bcf?: string;
    log_kow?: number;
    is_bioaccumulative: boolean;
  };
  persistence: {
    soil_half_life_days?: number;
    air_half_life_days?: number;
    is_persistent: boolean;
  };
  mobility: {
    koc?: string;
    is_mobile: boolean;
  };
  pbt_classification: {
    is_pbt: boolean;
    is_vpvb: boolean;
    is_pmt: boolean;
  };
}

export interface SafetyAndHandling {
  first_aid: {
    eyes?: string;
    skin?: string;
    inhalation?: string;
    ingestion?: string;
  };
  personal_protective_equipment: {
    respiratory?: string;
    hands?: string;
    eyes?: string;
    skin_body?: string;
  };
  fire_explosion: {
    flash_point?: string;
    autoignition_temp?: string;
    firefighting_media?: string;
  };
  spill_handling: {
    containment?: string;
    neutralization?: string;
  };
  storage_conditions?: string;
}

export interface SubstitutionGuidance {
  functional_uses: string[];
  hazard_driver: string;
  safer_alternatives: {
    chemical_class: string;
    examples: string[];
    benefit: string;
  }[];
}

export interface SourceProvenance {
  echa_chem: { linked: boolean; record_url?: string; last_synced?: string };
  kemi_prio: { linked: boolean; criteria_match?: string; last_synced?: string };
  hsdb_pubchem: { linked: boolean; cid?: number; last_synced?: string };
  epa_comptox: { linked: boolean; dtxsid?: string; last_synced?: string };
  epa_ecotox: { linked: boolean; test_count?: number; last_synced?: string };
  risctox_istas: { linked: boolean; concern_groups?: string[]; last_synced?: string };
}

export interface CirpassSocMapping {
  espr_category: 'REACH_SVHC_ARTICLE_57' | 'CLP_HARMONISED_HAZARD' | 'STOCKHOLM_POP_ANNEX' | 'RECYCLING_CIRCULARITY_INHIBITOR' | 'NONE';
  legal_basis: string;
  reporting_threshold: string; // e.g. "0.1% w/w (REACH Art 33 / ESPR Art 7)"
  typical_product_locations: string[]; // e.g. ["Flexible PVC cable jackets", "Internal coatings"]
  recycling_impact: 'HINDERS_MECHANICAL_RECYCLING' | 'CONTAMINATES_RECYCLED_FRACTION' | 'REQUIRES_SPECIALIZED_EXTRACTION' | 'NEUTRAL';
  dismantling_required: boolean;
  dismantling_instructions: string;
  scip_candidate: boolean;
  cirpass_jsonld_fragment: Record<string, any>;
}

export interface SubstanceOfConcern {
  id: string; // e.g. "cas-71-43-2"
  canonical_id: string; // CAS RN or EC Number
  created_at: string;
  updated_at: string;
  identifiers: ChemicalIdentifiers;
  concern_categories: ConcernCategory[];
  ghs_classification: GHSClassification;
  regulatory_status: RegulatoryStatus;
  prio_status: PrioStatus;
  toxicology: ToxicologyProfile;
  ecotoxicology: EcotoxicologyProfile;
  safety_and_handling: SafetyAndHandling;
  substitution: SubstitutionGuidance;
  sources_provenance: SourceProvenance;
  cirpass_dpp: CirpassSocMapping;
}
