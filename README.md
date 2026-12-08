<div align="center">

# SoC-Shield

> Multi-regional Substances of Concern (EU REACH SVHC, RoHS, Stockholm POPs, Swedish KemI PRIO, California Prop 65) compliance engine, CIRPASS-2 Digital Product Passport exporter, SHA-256 proof generator, and native MCP server.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)
[![Commercial License](https://img.shields.io/badge/Commercial_License-Available-gold.svg)](./COMMERCIAL-LICENSE.md)
[![MCP Ready](https://img.shields.io/badge/MCP-JSON--RPC_Ready-00c853.svg)](#model-context-protocol-mcp)
[![Try Free Hosted](https://img.shields.io/badge/Try_Free_Web_App-whattio.app-7c4dff.svg)](https://whattio.app)
[![Whitepaper](https://img.shields.io/badge/Whitepaper-WIO--WP--2026--004-10b981.svg)](https://research.whattio.me/papers/soc-shield-multi-regional-chemical-intelligence-dpp)

<br />

<img src="./docs/screenshots/soc-shield-matrix.jpg" alt="SoC-Shield Multi-Regional Substances of Concern Matrix" width="100%" />

</div>

---

## Visual Tour

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/soc-shield-dossier.jpg" alt="SoC-Shield Substance Dossier Modal with Dark Slate Specimen & 2D Toggle" />
      <br />
      <strong>Interactive Substance Dossier</strong> — Dark Slate specimen viewer with 1-click <code>SPECIMEN / 2D STRUCTURE</code> toggle, CAS/EC identifiers &amp; regulatory status.
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/soc-shield-bom-audit.jpg" alt="SoC-Shield 3-Tier BOM Compliance Audit" />
      <br />
      <strong>3-Tier BOM Compliance Audit</strong> — Instant CAS-roster screening across EU REACH/RoHS/POPs, Sweden KemI PRIO &amp; California Prop 65.
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/soc-shield-mcp-hub.jpg" alt="SoC-Shield 12 Native MCP Tools and REST API Console" />
      <br />
      <strong>Developer &amp; MCP Hub</strong> — 12 zero-auth HTTP JSON-RPC 2.0 tools (<code>/api/mcp</code>) and interactive REST API console.
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/soc-shield-specimens-mosaic.webp" alt="SoC-Shield 18-Archetype Offline Dark Slate Material Specimen Pack" />
      <br />
      <strong>18-Archetype Dark Slate Specimen Pack</strong> — Bundled offline macro WebPs covering all 2,747 catalog substances with zero external dependencies.
    </td>
  </tr>
</table>

---

## Three Ways to Use SoC-Shield

| Mode | Availability | Best For |
| :--- | :--- | :--- |
| **Free Web App (Hosted)** | [whattio.app](https://whattio.app) | Instant browser tryout with zero installation. |
| **Free Self-Hosted (Docker)** | `docker compose up` | Air-gapped corporate servers, local workstations, and edge hardware. |
| **Open Source Code (GitHub)** | This repository (**AGPLv3**) | Auditing, forking, extending, and integrating via MCP. |

> Need proprietary embedding, continuously updated EU REACH / KemI PRIO / Prop 65 / TSCA regulatory feeds, 15-year ESPR passport hosting, or multi-agent orchestration? See [Commercial Licensing](./COMMERCIAL-LICENSE.md) or [Asgaard Agentic OS](https://asgaard.whattio.me).

---

## Key Features

- **3-Tier Multi-Regional Risk Matrix (Project SOC-Shield):**
  - **Tier 1 — EU Compliance Gate (`Severity 2 / CRITICAL`):** EU REACH SVHC Candidate List, Annex XIV, RoHS Directive (2011/65/EU), and Stockholm POPs.
  - **Tier 2 — Sweden KemI PRIO Horizon Watch (`Severity 1 / STRATEGIC`):** 18–24 month early warning for phase-out substances (*Utfasningsämnen*) and safer green chemistry substitution guidance.
  - **Tier 3 — USA Export Readiness (`Severity 1 / REGIONAL`):** California Proposition 65 and US EPA TSCA export warning screening.
- **Full Bill of Materials (BOM) Compliance Auditing:** Screen component CAS rosters via Web UI, REST API (`POST /api/audit/bom`, `POST /api/cirpass/validate-bom`), or MCP tools with synthetic electronics and textile sample fixtures included in [`samples/`](./samples/).
- **CIRPASS-2 / Digital Product Passport & SCIP Exporters + SHA-256 Proofs:** Export verifiable `cirpass2.dpp.v2+jsonld`, `whattio.dpp.v2+jsonld`, and ECHA SCIP payloads with deterministic canonical **SHA-256 integrity proofs**.
- **Native Model Context Protocol (MCP):** Exposes **12 structured tools** over HTTP JSON-RPC at `/api/mcp` for autonomous AI agents.
- **Zero-Dependency Air-Gap Boot:** Auto-bootstraps the verified official baseline dataset (`2026.12-official`, `2,747` ECHA SVHC/POPs/Annex XVII, EU RoHS Annex II, California OEHHA Prop 65, and NIH PubChem substances — zero synthetic rows) and 5 synthetic demo product passports on first start—no external database, cloud login, or internet access required.
- **Bundled Dark Slate Material Specimen Pack & 2D Structure Toggle:** Includes 18 offline Dark Slate studio material archetype WebP assets (`public/assets/specimens/`) covering 100% of catalog cards with a 1-click **Material Specimen ↔ 2D Structure** toggle inside the interactive Dossier modal.

📄 **Research Whitepaper:** [WIO-WP-2026-004 — Multi-Regional Substances of Concern Intelligence for Digital Product Passports](https://research.whattio.me/papers/soc-shield-multi-regional-chemical-intelligence-dpp)

---

## Quick Start (Standalone — Zero External Dependencies)

```bash
git clone https://github.com/whattio/soc-shield.git
cd soc-shield
cp .env.example .env
docker compose up --build
```

Open `http://localhost:8080` in your browser. The verified official baseline dataset (`2026.12-official`) and 5 synthetic demo product passports are preloaded automatically on first boot.

### Run a Quick Synthetic BOM Audit

```bash
curl -sS -X POST http://localhost:8080/api/audit/bom \
  -H "Content-Type: application/json" \
  -d @samples/synthetic-electronics-bom.json | python3 -m json.tool
```

### Regulatory Data Boundary (Static Baseline vs. Live Feed)

This open-source repository ships with a **dated official baseline snapshot (`2026.12-official`, `2,747` substances, `0` synthetic chemical rows)** that builds cleanly offline inside SQLite.

For production environments requiring continuously updated EU REACH SVHC batches, KemI PRIO CLP ATP updates, California Prop 65 monthly gazettes, and TSCA sync, configure the optional commercial feed environment variables in `.env`:

```bash
WHATTIO_FEED_URL=https://feeds.whatt.io/v1/soc
WHATTIO_FEED_TOKEN=<your-commercial-feed-token>
```

You can also mount optional private or enterprise modules outside the open-source tree via `SOC_EXTENSIONS_DIR=/path/to/extensions` (must export `index.js`; disabled by default). Check active snapshot vs. live feed status anytime at `GET /api/feed/status`.

---

## Model Context Protocol (MCP)

`SoC-Shield` exposes an HTTP JSON-RPC 2.0 MCP endpoint at:

```text
POST http://localhost:8080/api/mcp
```

### Exposed Tools (12)

| Tool Name | Purpose |
| :--- | :--- |
| `soc_search` | Search substances by name, CAS RN, EC number, or formula with 3-lens (`standard`, `development`, `export`, `all`) and severity filters. |
| `soc_shield_risk_profile` | Retrieve the 3-tier multi-regional risk profile (EU Gate, Sweden KemI PRIO Horizon Watch, US Prop 65) for a chemical. |
| `soc_get_substance` | Fetch the complete standardized substance dossier (GHS, regulatory listings, toxicology, ecotoxicology, CIRPASS-2 mapping). |
| `soc_check_compliance` | Audit a Bill of Materials (CAS list) across REACH SVHC, Annex XIV/XVII, RoHS, POPs, KemI PRIO, and Prop 65. |
| `soc_enrich_substance` | On-demand enrichment of uncached chemicals against open public registries (NIH PubChem / HSDB / EPA CompTox) when network egress is permitted. |
| `soc_get_substitution` | Retrieve safer green chemistry substitution guidance based on KemI PRIO and RISCTOX criteria. |
| `soc_query_ecotoxicity` | Query aquatic and terrestrial ecotoxicity benchmarks (LC50, EC50, BCF, PBT/vPvB/PMT). |
| `soc_get_cirpass_dpp` | Retrieve the CIRPASS-2 / EU ESPR Article 7 JSON-LD chemical disclosure fragment for a substance. |
| `soc_builder_associate_product` | Associate substances, component locations, and `% w/w` concentrations to a Digital Product Passport URI. |
| `soc_get_products_by_substance` | Reverse supply-chain lookup: find all registered DPP products containing a given CAS number. |
| `soc_get_product_dpp_passport` | Retrieve a product's complete chemical safety passport, compliance verdict, and dismantling directives. |
| `soc_export_dpp_payload` | Export verifiable `cirpass` (JSON-LD), `whattio` (DPP v2 JSON), or `scip` (ECHA SCIP) payloads with SHA-256 integrity proofs. |

---

## Standalone (Free) vs. Asgaard Agentic OS

> **Asgaard is the Sovereign Agentic OS & MCP Fabric that turns any open-source app into an agent-driven, DPP-connected workspace citizen—running on hardware you own.** Built by **whatt.io** with a core focus on **Digital Product Passports (DPP)** and **Product Content Management (PCM)**, it unifies EU ESPR compliance, structured product content, and autonomous multi-agent workflows across your own infrastructure.

| Capability | Standalone (This Repo — Free AGPLv3) | Inside **Asgaard Agentic OS** (Commercial) |
| :--- | :---: | :---: |
| Full Web UI & Local Docker Deployment | ✅ | ✅ |
| Native `/api/mcp` Tool Server (12 Tools) | ✅ | ✅ |
| Dated Static Baseline Snapshot & Synthetic BOMs | ✅ | ✅ |
| Heimdal & 19-Bot Council Orchestration | — | ✅ |
| Live Automated EU Regulatory Feed Sync | — | ✅ (whatt.io Core SaaS) |
| 15-Year EN 18219–18223 DPP Registry & GS1 Resolver | — | ✅ (whatt.io Core SaaS) |
| Sovereign Enclave (CUDA / Ventuno Q / Spark Fleet) | — | ✅ |

Learn more at **[asgaard.whattio.me](https://asgaard.whattio.me)** · Try free hosted apps at **[whattio.app](https://whattio.app)**.

---

## Legal Disclaimer

SoC-Shield is served **"as-is"** as an open technical conduit for Digital Product Passport (DPP) compliance without warranty of any kind. Regulatory audits and official filings require independent verification against primary official source documents (ECHA, KemI, OEHHA, US EPA). See [`docs/REGULATORY_FAQ_AND_INTEGRATOR_GUIDE.md`](./docs/REGULATORY_FAQ_AND_INTEGRATOR_GUIDE.md) and `/legal`.

---

## License & Contributing

- **Open Source:** [GNU AGPLv3](./LICENSE)
- **Commercial / OEM / SaaS License:** [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)
- **Third-Party Notices:** [NOTICE](./NOTICE)
- **Security Policy:** [SECURITY.md](./SECURITY.md)
- **Contributing:** Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.
