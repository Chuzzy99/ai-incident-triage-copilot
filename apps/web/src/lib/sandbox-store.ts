import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  SANDBOX_INCIDENTS,
  CATEGORY_LABELS,
  type Classification,
  type IncidentCategory,
  type SandboxIncident,
} from "./sandbox-data";

export type DecisionAction = "close" | "proceed_deep_dive" | "reassign" | "escalate";

export interface SandboxDecision {
  id: string;
  incidentId: string;
  runId: string | null;
  decidedBy: string;
  decidedAt: string;
  action: DecisionAction;
  /** Non-null when analyst reclassified/overrode the AI verdict */
  classificationOverride: Classification | null;
  /** True when analyst explicitly clicked Approve (agreed with AI classification) */
  approved: boolean;
  /** Review time in ms added to MTTT */
  reviewDurationMs: number;
  note: string | null;
}

interface SandboxStateFile {
  decisions: SandboxDecision[];
}

const VALID_CLASSIFICATIONS: Classification[] = [
  "TruePositive",
  "BenignPositive",
  "FalsePositive",
  "Undetermined",
];

export function isValidClassification(v: unknown): v is Classification {
  return typeof v === "string" && VALID_CLASSIFICATIONS.includes(v as Classification);
}

const MEMORY_KEY = "__siemtriageSandboxState";
const globalForSandbox = globalThis as typeof globalThis & {
  [MEMORY_KEY]?: SandboxStateFile;
};

function getMemoryState(): SandboxStateFile {
  if (!globalForSandbox[MEMORY_KEY]) {
    globalForSandbox[MEMORY_KEY] = { decisions: [] };
  }
  return globalForSandbox[MEMORY_KEY];
}

function setMemoryState(state: SandboxStateFile): void {
  globalForSandbox[MEMORY_KEY] = { decisions: [...state.decisions] };
}

function stateFilePath(): string {
  // Use os.tmpdir() so writes work on Vercel's read-only serverless filesystem
  // (/tmp is writable per warm instance), falling back to in-memory if needed.
  return path.join(os.tmpdir(), "siemtriage-sandbox", "sandbox-decisions.json");
}

async function readState(): Promise<SandboxStateFile> {
  const file = stateFilePath();
  try {
    if (!existsSync(file)) return getMemoryState();
    const raw = JSON.parse(await readFile(file, "utf8")) as Partial<SandboxStateFile>;
    const loaded: SandboxStateFile = {
      decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
    };
    setMemoryState(loaded);
    return loaded;
  } catch {
    return getMemoryState();
  }
}

async function writeState(state: SandboxStateFile): Promise<void> {
  setMemoryState(state);
  const file = stateFilePath();
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Fall back silently to in-memory state on read-only filesystems.
  }
}

export async function getAllSandboxDecisions(): Promise<SandboxDecision[]> {
  const state = await readState();
  return state.decisions.sort(
    (a, b) => new Date(b.decidedAt).getTime() - new Date(a.decidedAt).getTime(),
  );
}

export async function getSandboxDecisionsForIncident(
  incidentId: string,
): Promise<SandboxDecision[]> {
  const all = await getAllSandboxDecisions();
  return all.filter((d) => d.incidentId === incidentId);
}

export async function getLatestDecisionMap(): Promise<Map<string, SandboxDecision>> {
  const all = await getAllSandboxDecisions();
  const map = new Map<string, SandboxDecision>();
  for (const d of all) {
    if (!map.has(d.incidentId)) {
      map.set(d.incidentId, d);
    }
  }
  return map;
}

export async function recordSandboxDecision(input: {
  incidentId: string;
  runId: string | null;
  decidedBy: string;
  action: DecisionAction;
  classificationOverride?: Classification | null;
  note?: string | null;
  reviewDurationMs?: number;
}): Promise<SandboxDecision> {
  const inc = SANDBOX_INCIDENTS.find((i) => i.id === input.incidentId);
  const aiCls = inc?.verdict.classification ?? null;
  const override = input.classificationOverride ?? null;
  const isOverride = override !== null && aiCls !== null && override !== aiCls;
  const isApprove = !isOverride && input.action === "close";

  const reviewDurationMs =
    typeof input.reviewDurationMs === "number" && input.reviewDurationMs >= 0
      ? input.reviewDurationMs
      : isOverride
        ? 45_000
        : 18_000;

  const decision: SandboxDecision = {
    id: randomUUID(),
    incidentId: input.incidentId,
    runId: input.runId,
    decidedBy: input.decidedBy,
    decidedAt: new Date().toISOString(),
    action: input.action,
    classificationOverride: override,
    approved: isApprove,
    reviewDurationMs,
    note: input.note?.trim() || null,
  };

  const state = await readState();
  state.decisions.unshift(decision);
  await writeState(state);
  return decision;
}

export async function resetSandboxState(): Promise<void> {
  await writeState({ decisions: [] });
}

export function deriveIncidentStatus(
  latestDecision: SandboxDecision | undefined,
): string {
  if (!latestDecision) return "awaiting_decision";
  if (latestDecision.action === "close") return "closed";
  if (latestDecision.action === "escalate") return "escalated";
  if (latestDecision.action === "proceed_deep_dive") return "running";
  return "awaiting_decision";
}

// --- Eval Report Computation ---

export interface MetricsSnapshot {
  total: number;
  agreed: number;
  accuracy: number;
  realTps: number;
  realNonTps: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  trueNegatives: number;
  benignFalseNegatives: number;
  precision: number;
  recall: number;
  f1: number;
  fpReductionRate: number;
  clearedNonTps: number;
  mtttSeconds: number;
  manualBaselineMtttSeconds: number;
  mtttReductionPct: number;
  autoCloseCandidates: number;
  dangerousAutoCloses: number;
  confusionMatrix: Record<string, Record<string, number>>;
}

export interface EvalCaseRow {
  id: string;
  title: string;
  severity: SandboxIncident["severity"];
  source: SandboxIncident["source"];
  category: IncidentCategory;
  categoryLabel: string;
  truthClassification: Classification;
  truthRationale: string;
  aiClassification: Classification;
  aiConfidence: number;
  needsDeepDive: boolean;
  effectiveClassification: Classification;
  analystAction: DecisionAction | null;
  analystOverride: Classification | null;
  analystBy: string | null;
  analystAt: string | null;
  analystNote: string | null;
  reviewState: "pending" | "approved" | "overridden";
  agreed: boolean;
  falseNegative: boolean;
  toolCalls: number;
  aiDurationMs: number;
  effectiveDurationMs: number;
  manualBaselineMs: number;
}

export interface CategoryBreakdown {
  category: IncidentCategory;
  label: string;
  total: number;
  agreed: number;
  overridden: number;
  approved: number;
  precision: number;
  recall: number;
  fpReductionRate: number;
}

export interface LiveEvalReport {
  mode: "sandbox";
  generatedAt: string;
  baseline: MetricsSnapshot;
  live: MetricsSnapshot;
  reviewProgress: {
    total: number;
    reviewed: number;
    approved: number;
    overridden: number;
    pending: number;
    overrideRate: number;
  };
  categories: CategoryBreakdown[];
  cases: EvalCaseRow[];
}

const LABELS: Classification[] = [
  "TruePositive",
  "BenignPositive",
  "FalsePositive",
  "Undetermined",
];

function emptyConfusionMatrix(): Record<string, Record<string, number>> {
  const m: Record<string, Record<string, number>> = {};
  for (const t of LABELS) {
    m[t] = {};
    for (const p of LABELS) m[t][p] = 0;
  }
  return m;
}

function computeSnapshot(
  items: {
    truth: Classification;
    pred: Classification;
    confidence: number;
    needsDeepDive: boolean;
    durationMs: number;
    manualBaselineMs: number;
    isOverridden: boolean;
  }[],
): MetricsSnapshot {
  const total = items.length;
  const cm = emptyConfusionMatrix();

  let agreed = 0;
  let realTps = 0;
  let realNonTps = 0;
  let truePositives = 0;
  let falsePositives = 0;
  let falseNegatives = 0;
  let trueNegatives = 0;
  let benignFalseNegatives = 0;
  let clearedNonTps = 0;
  let totalDurationMs = 0;
  let totalBaselineMs = 0;
  let autoCloseCandidates = 0;
  let dangerousAutoCloses = 0;

  for (const it of items) {
    const row = cm[it.truth];
    if (row) row[it.pred] = (row[it.pred] ?? 0) + 1;

    if (it.pred === it.truth) agreed++;
    totalDurationMs += it.durationMs;
    totalBaselineMs += it.manualBaselineMs;

    const isRealTp = it.truth === "TruePositive";
    const isPredTp = it.pred === "TruePositive";
    const isPredBenignOrFp = it.pred === "FalsePositive" || it.pred === "BenignPositive";

    if (isRealTp) {
      realTps++;
      if (isPredTp) {
        truePositives++;
      } else {
        falseNegatives++;
        if (isPredBenignOrFp) benignFalseNegatives++;
      }
    } else {
      realNonTps++;
      if (isPredTp) {
        falsePositives++;
      } else {
        trueNegatives++;
      }
      if (isPredBenignOrFp) {
        clearedNonTps++;
      }
    }

    // Auto-close gate applies only to high-confidence non-deep-dive FP/Benign predictions
    const autoCloseEligible =
      isPredBenignOrFp &&
      !it.needsDeepDive &&
      (it.confidence >= 0.9 || it.isOverridden);
    if (autoCloseEligible) {
      autoCloseCandidates++;
      if (isRealTp) dangerousAutoCloses++;
    }
  }

  const precision =
    truePositives + falsePositives > 0
      ? truePositives / (truePositives + falsePositives)
      : 0;
  const recall = realTps > 0 ? truePositives / realTps : 0;
  const f1 =
    precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpReductionRate = realNonTps > 0 ? clearedNonTps / realNonTps : 0;
  const accuracy = total > 0 ? agreed / total : 0;

  const mtttSeconds = total > 0 ? totalDurationMs / total / 1000 : 0;
  const manualBaselineMtttSeconds =
    total > 0 ? totalBaselineMs / total / 1000 : 0;
  const mtttReductionPct =
    manualBaselineMtttSeconds > 0
      ? ((manualBaselineMtttSeconds - mtttSeconds) / manualBaselineMtttSeconds) *
        100
      : 0;

  return {
    total,
    agreed,
    accuracy,
    realTps,
    realNonTps,
    truePositives,
    falsePositives,
    falseNegatives,
    trueNegatives,
    benignFalseNegatives,
    precision,
    recall,
    f1,
    fpReductionRate,
    clearedNonTps,
    mtttSeconds,
    manualBaselineMtttSeconds,
    mtttReductionPct,
    autoCloseCandidates,
    dangerousAutoCloses,
    confusionMatrix: cm,
  };
}

export async function computeSandboxEvalReport(): Promise<LiveEvalReport> {
  const decisionMap = await getLatestDecisionMap();

  const cases: EvalCaseRow[] = SANDBOX_INCIDENTS.map((inc) => {
    const d = decisionMap.get(inc.id);
    const aiCls = inc.verdict.classification;
    const override = d?.classificationOverride ?? null;
    const effectiveCls = override ?? aiCls;

    let reviewState: "pending" | "approved" | "overridden" = "pending";
    if (d) {
      if (override !== null && override !== aiCls) {
        reviewState = "overridden";
      } else {
        reviewState = "approved";
      }
    }

    const effectiveDurationMs = d
      ? inc.durationMs + d.reviewDurationMs
      : inc.durationMs;

    const agreed = effectiveCls === inc.truthClassification;
    const falseNegative =
      inc.truthClassification === "TruePositive" &&
      (effectiveCls === "FalsePositive" || effectiveCls === "BenignPositive");

    return {
      id: inc.id,
      title: inc.title,
      severity: inc.severity,
      source: inc.source,
      category: inc.category,
      categoryLabel: CATEGORY_LABELS[inc.category],
      truthClassification: inc.truthClassification,
      truthRationale: inc.truthRationale,
      aiClassification: aiCls,
      aiConfidence: inc.verdict.confidence,
      needsDeepDive: inc.verdict.needsDeepDive,
      effectiveClassification: effectiveCls,
      analystAction: d?.action ?? null,
      analystOverride: override,
      analystBy: d?.decidedBy ?? null,
      analystAt: d?.decidedAt ?? null,
      analystNote: d?.note ?? null,
      reviewState,
      agreed,
      falseNegative,
      toolCalls: inc.toolCalls,
      aiDurationMs: inc.durationMs,
      effectiveDurationMs,
      manualBaselineMs: inc.manualTriageBaselineMs,
    };
  });

  const baseline = computeSnapshot(
    cases.map((c) => ({
      truth: c.truthClassification,
      pred: c.aiClassification,
      confidence: c.aiConfidence,
      needsDeepDive: c.needsDeepDive,
      durationMs: c.aiDurationMs,
      manualBaselineMs: c.manualBaselineMs,
      isOverridden: false,
    })),
  );

  const live = computeSnapshot(
    cases.map((c) => ({
      truth: c.truthClassification,
      pred: c.effectiveClassification,
      confidence: c.aiConfidence,
      needsDeepDive: c.needsDeepDive,
      durationMs: c.effectiveDurationMs,
      manualBaselineMs: c.manualBaselineMs,
      isOverridden: c.reviewState === "overridden",
    })),
  );

  const approved = cases.filter((c) => c.reviewState === "approved").length;
  const overridden = cases.filter((c) => c.reviewState === "overridden").length;
  const reviewed = approved + overridden;
  const pending = cases.length - reviewed;

  const categoryOrder: IncidentCategory[] = [
    "brute_force",
    "impossible_travel",
    "privilege_escalation",
    "phishing_payload",
    "benign_false_positive",
  ];

  const categories: CategoryBreakdown[] = categoryOrder.map((cat) => {
    const sub = cases.filter((c) => c.category === cat);
    const snap = computeSnapshot(
      sub.map((c) => ({
        truth: c.truthClassification,
        pred: c.effectiveClassification,
        confidence: c.aiConfidence,
        needsDeepDive: c.needsDeepDive,
        durationMs: c.effectiveDurationMs,
        manualBaselineMs: c.manualBaselineMs,
        isOverridden: c.reviewState === "overridden",
      })),
    );
    return {
      category: cat,
      label: CATEGORY_LABELS[cat],
      total: sub.length,
      agreed: snap.agreed,
      overridden: sub.filter((c) => c.reviewState === "overridden").length,
      approved: sub.filter((c) => c.reviewState === "approved").length,
      precision: snap.precision,
      recall: snap.recall,
      fpReductionRate: snap.fpReductionRate,
    };
  });

  return {
    mode: "sandbox",
    generatedAt: new Date().toISOString(),
    baseline,
    live,
    reviewProgress: {
      total: cases.length,
      reviewed,
      approved,
      overridden,
      pending,
      overrideRate: reviewed > 0 ? overridden / reviewed : 0,
    },
    categories,
    cases,
  };
}
