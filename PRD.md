# Product Requirements Document (PRD): SIEMTriage — AI Incident Triage Copilot

**Document Owner:** Product & Security Engineering  
**Status:** v1.0 Shipped (Offline Sandbox & HITL Eval) / v2.0 Planned  
**Last Updated:** December 2026  

---

## 1. Executive Summary & Problem Statement

Modern Security Operations Centers (SOCs) operating **Microsoft Sentinel** and **Defender XDR** face chronic alert fatigue. Tier-1 analysts routinely spend **12–25 minutes per incident** pivoting manually across sign-in logs, Entra ID risky-user profiles, threat-intelligence APIs, and endpoint timelines—only to close **70–85%** of alerts as false positives or benign positives.

This operational bottleneck produces three compounding failures:
1. **Delayed containment on real threats:** High-severity true positives (password sprays, AiTM token replays, LSASS dumps, C2 beacons) sit behind queues of low-value noise.
2. **Inconsistent triage rigor:** Under shift pressure, analysts skip KQL enrichment steps or close ambiguous alerts with incomplete audit trails.
3. **Opaque AI adoption risk:** Unconstrained "autonomous SOC" tools cannot be trusted to auto-close security incidents without verifiable evidence trails, human oversight, and quantitative safety gates.

**SIEMTriage** solves this by automating **read-only Tier-1 investigation** using a tool-restricted AI agent (`submit_verdict` zod schema enforcement) paired with a **Human-in-the-Loop (HITL) decision console** and a **live evaluation harness (`/eval`)** that gates autonomy on a strict safety requirement: **zero dangerous auto-closes**.

---

## 2. Goals & Non-Goals

### Goals (v1.0)
- Reduce **Mean Time to Triage (MTTT)** from ~16–20 minutes (manual Tier-1 baseline) to **under 90 seconds** of AI-assisted analysis plus brief analyst review.
- Deliver a **zero-infrastructure Offline Sandbox Mode** (`TRIAGE_DEMO_MODE=1`) with **25 realistic incidents** spanning brute-force logins, impossible travel, privilege escalation, phishing payloads, and benign false positives.
- Enable **Human-in-the-Loop Analyst Overrides** where SOC analysts can approve or reclassify AI verdicts and immediately inspect live updates to MTTT, False-Positive Reduction Rate, Precision, Recall, F1, Confusion Matrix, and the Auto-Close Gate.
- Enforce **evidence-backed, schema-validated verdicts** (`submit_verdict` tool) with zero autonomous destructive actions at the agent layer.

### Non-Goals (v1.0)
- Fully autonomous host isolation, user disabling, or account remediation without human approval.
- Multi-SIEM ingestion beyond Microsoft Sentinel and Defender XDR (planned for v2).
- Custom LLM fine-tuning on tenant-specific alert histories.

---

## 3. User Personas

| Persona | Role & Goals | Key Pain Points | Primary SIEMTriage Workflow |
|---|---|---|---|
| **Alex — Tier-1 SOC Analyst** | High-volume alert triage; needs fast context gathering and clear escalation recommendations. | Context-switching across 5+ portals; repetitive KQL queries; fear of missing a real breach. | Reviews AI verdict + evidence trail in **Incident Queue** (`/`) and **Incident Detail** (`/incidents/[id]`); clicks **Approve AI Verdict** or **Override**. |
| **Priya — Tier-2 Incident Responder / Threat Hunter** | Deep-dive forensics on confirmed True Positives; containment & root-cause analysis. | Receiving escalated tickets with vague notes ("looks suspicious") and no queries to reproduce. | Reads structured **deep-dive plans**, KQL evidence observations, and recommended actions; triggers `proceed_deep_dive` or `escalate`. |
| **Marcus — SOC Manager / Security Director** | Owns SLA compliance (MTTT/MTTR), analyst burnout, detection efficacy, and budget ROI. | No empirical proof of whether AI triage actually reduces false positives or introduces dangerous blind spots. | Monitors **Eval Dashboard** (`/eval`): tracks MTTT reduction, False-Positive Reduction Rate, Precision/Recall, Override Rate, and the **Dangerous Auto-Close Gate**. |
| **Elena — Security Auditor / GRC Lead** | Verifies compliance (SOC 2, ISO 27001, NIST 800-53) and AI governance controls. | Black-box AI decisions with no attribution, timestamps, or proof of human authorization. | Audits append-only **tool calls**, **agent reasoning traces**, and **analyst decision history** with rationale notes. |

---

## 4. Product Design & Key Trade-Offs

| Decision | Chosen Approach | Alternative Considered | Rationale & Trade-Off |
|---|---|---|---|
| **Agent Autonomy Boundary** | **Read-only agent + Human-in-the-Loop execution.** Agent recommends actions; humans approve/override. | Auto-remediation playbooks triggered directly by LLM output. | Eliminates catastrophic false-positive disruption (e.g., disabling a critical service account) and preserves human audit accountability. *Trade-off:* Slightly higher analyst click overhead (~18–45s/incident). |
| **Verdict Interface** | **Strict `submit_verdict` tool with Zod schema validation.** | Free-text Markdown summary parsed by regex/LLM-as-a-judge. | Guarantees every claim maps to structured evidence, confidence score, classification enum, and deep-dive flag. *Trade-off:* Less flexible prose; requires schema versioning. |
| **Two-Phase Agent Split** | Fast **Triage Agent** on all alerts; **Investigation Agent** only after analyst clicks "Proceed (deep dive)". | Single long-running agent executing full forensics on every alert. | Keeps per-incident token cost and latency low when ~70–85% of incidents close at triage. *Trade-off:* Additional handoff step for complex true positives. |
| **Evaluation Safety Gate** | Hard gate: `dangerousAutoCloses === 0` before enabling any auto-close rule in production. | Optimize solely for overall accuracy (%). | Accuracy hides asymmetric security risk: missing 1 real ransomware/AiTM breach outweighs closing 50 false positives. *Trade-off:* Delays full auto-closure rollout until recall and calibration are proven. |
| **Sandbox Persistence** | Built-in 25-incident TypeScript dataset + local JSON state (`eval-output/sandbox-decisions.json`). | Require Docker Postgres/Redis even for evaluation demos. | Instant zero-dependency onboarding for executives, evaluators, and engineers in under 60 seconds. *Trade-off:* Single-node local state (not intended for multi-replica production). |

---

## 5. Key Performance Indicators (KPIs) & Targets

| Metric | Definition | Manual SOC Baseline | Sandbox AI Baseline (v1) | Production Target (v2) |
|---|---|---|---|---|
| **Mean Time to Triage (MTTT)** | Mean seconds from incident creation to triage verdict (including HITL review overhead). | ~16.5 min (990s) | ~52–75s (**>92% reduction**) | <60s (AI + rapid confirm) |
| **False-Positive Reduction Rate** | `%` of true FP/BP incidents accurately cleared without escalating to Tier-2 as TP. | ~70% (manual fatigue drift) | **92.3%** (12/13 cleared) | ≥95% |
| **True Positive Precision** | `TP / (TP + FP)` — share of escalated TP alerts that are genuinely malicious. | ~65–75% | **90.9%** (10/11) | ≥92% |
| **True Positive Recall** | `TP / (TP + FN)` — share of real attacks correctly flagged as True Positive. | ~90–95% | **83.3%** (10/12; HITL raises to 100%) | ≥96% |
| **Dangerous Auto-Closes** | High-confidence (`≥0.90`), non-deep-dive FP/Benign predictions on real TPs. | N/A | **0** (Hard gate) | **0 (Mandatory)** |
| **Analyst Override Rate** | `%` of reviewed AI verdicts reclassified by a human analyst. | N/A | Tracks live on `/eval` | <10% steady state |
| **Evidence Completeness** | `%` of verdicts backed by ≥1 reproducible tool/KQL observation. | ~45% | **100%** (enforced by schema) | 100% |

---

## 6. v2 Roadmap

### Phase 1 — Production Hardening (Q1)
- **Entra ID SSO & RBAC:** Replace dev cookie stub (`apps/web/src/lib/auth.ts`) with NextAuth + Microsoft Entra ID provider supporting Tier-1, Tier-2, and SOC Manager roles.
- **Persistent DB Eval Sync:** Connect `/eval` directly to Postgres `triage_runs` and `decisions` tables alongside offline JSON exports for continuous drift monitoring.
- **Azure Container Apps IaC:** Ship Terraform/Bicep templates for Web, Worker, Azure Database for PostgreSQL, Azure Cache for Redis, and Managed Identity permissions.

### Phase 2 — Deep-Dive Investigation Agent & Feedback Loop (Q2)
- **Phase-2 Investigation Agent:** Execute analyst-approved `deepDivePlan` steps with expanded read-only hunting tools (mailbox trace, full MDE process tree, cloud trail correlation).
- **Override-to-Prompt Feedback Loop:** Automatically surface analyst overrides on `/eval` as candidate few-shot examples and regression test fixtures to prevent repeat misclassifications.
- **Confidence Calibration:** Track Brier score and reliability curves per incident category so `≥0.90` auto-close thresholds stay statistically calibrated.

### Phase 3 — Multi-SIEM & Guardrailed Action Execution (Q3)
- **Connector Expansion:** Add CrowdStrike Falcon, Splunk, and Google SecOps (Chronicle) backends behind the existing `SocBackend` interface.
- **One-Click Guardrailed Response:** Optional Logic App / Defender API execution buttons for approved `revoke_sessions`, `isolate_host`, and `block_indicator` actions with dual-analyst approval for privileged accounts.
