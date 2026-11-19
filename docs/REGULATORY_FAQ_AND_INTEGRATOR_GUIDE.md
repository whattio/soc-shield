# whatt.io SoC Intelligence // Regulatory FAQ & DPP Integrator Guide

> **Authoritative Technical & Regulatory Reference for Digital Product Passport (DPP) Builders, Compliance Officers, and Enterprise Manufacturers**  
> *Last Updated: December 2026 | Active Database Snapshot: `v2026.12-official` (0 synthetic chemical rows)*

---

## 📋 Executive Summary

As the European Union rolls out the **Ecodesign for Sustainable Products Regulation (ESPR)** and the **CIRPASS-2** Digital Product Passport (DPP) standards, manufacturers and supply chain integrators face strict chemical disclosure obligations.

This guide answers the critical regulatory, architectural, and data provenance questions encountered when integrating the **whatt.io Substances of Concern (SoC) Database** (`soc.product-passports.eu`) into ERP systems, PLM software, and digital product passport pipelines.

---

## ❓ Frequently Asked Questions (Q&A)

### 1. Are all substances in the EU CLP Regulation included in this database?

> **Short Answer: No — and intentionally so.**

The EU **CLP Regulation (EC) No 1272/2008** (*Classification, Labelling and Packaging*) is an overarching chemical hazard system whose Classification & Labelling (C&L) Inventory contains **over 200,000 chemical substances**. This includes chemicals classified for mild, non-critical hazards such as mild eye irritation (`H319`), flammability (e.g. ethanol), or skin dryness.

The **whatt.io SoC Database** is engineered specifically for **Substances of Concern (SoC)** as legally defined under **EU ESPR Article 2(28)**. Our official catalog of **2,747 agency-verified substances** (0 synthetic chemical rows) isolates the sharp regulatory risk-core:

1. **CLP Annex VI Harmonised Classifications with High Hazard:**
   * **CMR 1A/1B:** Carcinogens, Mutagens, and Reprotoxics (`H350`, `H340`, `H360`).
   * **New CLP Hazard Classes (EU 2023/707):** Endocrine Disruptors (`ED HH 1/2`, `ED ENV 1/2`), `PBT`, `vPvB`, `PMT`, and `vPvM`.
   * **Respiratory Sensitizers:** Category 1 (`H334`).
2. **ECHA REACH SVHCs (Candidate List):** All official substances meeting Article 57 criteria.
3. **Restricted & Banned Substances:** REACH Annex XIV (Authorisation), REACH Annex XVII (Restrictions), EU RoHS Directive, and Stockholm POPs.
4. **Swedish KemI PRIO:** Phase-Out (*Utfasningsämnen*) and Priority Risk-Reduction (*Prioriterade riskminskningsämnen*).
5. **California Proposition 65:** Carcinogens and reproductive toxicants requiring US market warning labels.

#### What if a supplier provides a CAS number not in the 2,747 catalog?
Our engine provides **Live On-Demand Ingestion** (`+ INGEST CHEMICAL` in the UI, `POST /api/substances/enrich`, or MCP tool `soc_enrich_substance`). Simply provide the CAS number or chemical name; the engine queries NIH PubChem and ECHA live, evaluates its GHS/CLP hazard statements, and catalogs it within 2 seconds.

---

### 2. What legally qualifies a chemical as a "Substance of Concern" (SoC) under ESPR?

Under **EU ESPR Article 2(28)**, a Substance of Concern is defined as any substance that:
* **(a)** Meets the criteria to be identified as a Substance of Very High Concern (SVHC) under **REACH Article 57**.
* **(b)** Is assigned a harmonised classification under **CLP Regulation (EC) No 1272/2008** in one of the priority hazard classes:
  * Carcinogenicity (Cat 1A/1B)
  * Germ cell mutagenicity (Cat 1A/1B)
  * Reproductive toxicity (Cat 1A/1B)
  * Endocrine disruption for human health or the environment (Cat 1 or 2)
  * Persistent, Bioaccumulative and Toxic (PBT) or very Persistent, very Bioaccumulative (vPvB)
  * Persistent, Mobile and Toxic (PMT) or very Persistent, very Mobile (vPvM)
  * Respiratory sensitization (Cat 1)
  * Specific Target Organ Toxicity - Repeated Exposure (STOT RE Cat 1/2)
* **(c)** Negatively affects the **reuse, refurbishment, remanufacturing, or recycling** of materials in the product.

Every substance in our database is tagged with its formal **CIRPASS-2 ESPR legal basis** (e.g. `ESPR Article 2(28)(a)` or `CLP_HARMONISED_HAZARD`).

---

### 3. What concentration thresholds trigger disclosure in a Digital Product Passport?

| Regulatory Regime | General Reporting Threshold | Legal Basis | Action Required |
|---|---|---|---|
| **EU REACH SVHC** | **> 0.1% w/w** (0.1% weight-by-weight of any component article) | REACH Article 33 | Mandatory supply chain notification & SCIP registry filing |
| **EU RoHS Directive** | **0.1% w/w** (1000 ppm) for Pb, Hg, Cr(VI), PBB, PBDE, Phthalates; **0.01% w/w** (100 ppm) for Cadmium | RoHS Directive 2011/65/EU | Legal ban on EU placement without explicit exemption |
| **Stockholm POPs** | **Strict Zero / Trace Limits** (e.g. PFOA: 0.025 mg/kg; PFHxS: 0.025 mg/kg) | Regulation (EU) 2019/1021 | Total prohibition; border seizure |
| **CIRPASS-2 / ESPR** | **> 0.1% w/w** or delegated act threshold | ESPR Article 7 & CIRPASS-2 | Machine-readable JSON-LD fragment embedded in DPP |
| **California Prop 65** | **Exposure-based** (No Significant Risk Levels - NSRL / MADL) | CA Health & Safety Code § 25249.6 | Warning label required on product packaging for US distribution |

*Note: In the EU "Once an Article, Always an Article" (O5A) ruling (Court of Justice Case C-106/14), the 0.1% threshold applies to **each individual homogeneous component**, not the total weight of the finished product.*

---

### 4. What happens when official databases add or reclassify substances? How is our audit secured?

Chemical regulatory lists update frequently:
* **ECHA SVHC Candidate List:** Updated **bi-annually** (every January and June/July).
* **California Prop 65:** Updated **continuously** throughout the year.
* **KemI PRIO:** Updated alongside EU CLP ATP (Adaptation to Technical Progress) cycles.

#### How whatt.io secures data integrity & prevents "Silent Compliance Drift":
1. **Immutable Point-in-Time Versioning:**  
   Every audit (`POST /api/audit/bom` or `/api/substances/check-compliance`) embeds an official snapshot tag (e.g. `v2026.12-official`). This supports verifiable auditability: *"This Bill of Materials was certified compliant against whatt.io Snapshot v2026.12-official (ECHA SVHC / POPs / Annex XVII, California OEHHA Prop 65, NIH PubChem)."*
2. **Reverse Horizon Alerts for DPPs:**  
   When an existing chemical is upgraded in severity (e.g. from nominal to SVHC), our database queries the `product_soc_associations` table to identify registered product passports containing that CAS number, generating automated re-certification alerts.
3. **Controlled Ingestion & Staging Validation:**  
   Sync workers run in a staging environment first to verify schema stability and prevent identifier regressions before promoting data to the production catalog.

---

### 5. Why does a chemical pass EU REACH SVHC but trigger a Swedish KemI PRIO or California Prop 65 warning?

This multi-regional discrepancy is the core reason we created **Project: SOC-Shield** with its **3-Lens Architecture**:

* **Tier 1 — EU Legal Necessity (Severity 2):**  
  Measures *current EU legality*. If a substance is on the REACH SVHC Candidate List, Annex XIV, or RoHS, selling the product above threshold without disclosure or authorization is illegal in the EU.
* **Tier 2 — Sweden KemI PRIO Horizon Watch (Severity 1 Strategic):**  
  Sweden's Chemicals Agency (KemI) identifies *emerging hazards* (Utfasningsämnen) that are toxic, persistent, or bioaccumulative, even if the EU has not yet completed the multi-year bureaucratic process of adding them to REACH SVHC.  
  *Integrator Takeaway:* This serves as an **18–24 month early warning**. Design engineers should begin green substitution R&D before the substance becomes an EU legal ban.
* **Tier 3 — USA California Proposition 65 (Severity 1 Regional):**  
  A product may be 100% legal under EU REACH without any warnings, but if it contains trace carcinogens (e.g. styrene, titanium dioxide airborne particles) or reproductive toxicants, exporting to the United States without a Proposition 65 warning label exposes the brand to private citizen bounty lawsuits.

---

### 6. How do we embed chemical compliance into our Digital Product Passports?

Every chemical record in our database automatically outputs a standardized **CIRPASS-2 Core Ontology (CO)** fragment.

#### Example API Call:
```bash
GET /api/substances/80-05-7/dpp
```

#### Example JSON-LD Fragment for DPP Injection:
```json
{
  "@context": "https://cirpass.eu/ontology/v1.2/dpp-core.jsonld",
  "@type": "cirpass:SubstanceOfConcern",
  "cirpass:casNumber": "80-05-7",
  "cirpass:ecNumber": "201-245-8",
  "cirpass:chemicalName": "Bisphenol A (BPA)",
  "cirpass:regulatoryBasis": "REACH Article 57 (Toxic for reproduction, Endocrine disruptor)",
  "cirpass:esprCategory": "CLP_HARMONISED_HAZARD",
  "cirpass:reportingThreshold": "0.1% w/w",
  "cirpass:scipNotificationRequired": true,
  "cirpass:dismantlingRequired": true,
  "cirpass:dismantlingInstructions": "Separate polymer matrix prior to mechanical recycling to avoid batch contamination.",
  "cirpass:recyclingImpact": "NEGATIVE"
}
```

---

### 7. What is the legal standing of the whatt.io SoC Database?

As documented in our official [Legal Terms of Use](https://soc.product-passports.eu/legal):
* whatt.io acts as an **open technical aggregator and conduit**. We do not alter raw regulatory data provided by governmental agencies.
* The database is served **"AS IS" and "AS AVAILABLE"**.
* While our database dramatically accelerates BOM compliance and DPP authoring, enterprise manufacturers and compliance auditors retain the **legal duty of verification** (§ 5) against primary official gazettes (ECHA Official Journal, KemI registers) prior to making final regulatory declarations or CE mark certifications.

---

## 📞 Integrator Support & Developer Hub

* **Live Web Portal:** [https://soc.product-passports.eu](https://soc.product-passports.eu)
* **Developer & MCP Hub:** [https://soc.product-passports.eu/#view-developer](https://soc.product-passports.eu/#view-developer)
* **Data Provenance Ledger:** `GET https://soc.product-passports.eu/api/provenance`
* **Contact & Enterprise Inquiries:** `contact@whatt.io`
