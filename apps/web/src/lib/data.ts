import {
  SANDBOX_INCIDENTS,
  CATEGORY_LABELS,
  getSandboxIncidentById,
  type Classification,
  type IncidentCategory,
} from "./sandbox-data";
import {
  deriveIncidentStatus,
  getLatestDecisionMap,
  getSandboxDecisionsForIncident,
} from "./sandbox-store";

/**
 * Data layer abstraction. In production (DB-backed) this calls Drizzle.
 * In TRIAGE_DEMO_MODE=1 this uses the standalone 25-incident Sandbox dataset
 * plus a persistent local JSON decision store so the full UI, HITL overrides,
 * and /eval dashboard work with zero external infrastructure or credentials.
 */

export interface IncidentRow {
  id: string;
  title: string;
  severity: string;
  source: string;
  status: string;
  lastSeenAt: Date;
  assignee: string | null;
  rawSnapshot: unknown;
  createdTimeUtc: Date;
  category?: IncidentCategory;
  categoryLabel?: string;
}

export interface IncidentQueueRow extends IncidentRow {
  latestRunId: string | null;
  latestClassification: string | null;
  latestConfidence: number | null;
  latestNeedsDeepDive: boolean | null;
  latestAnalystAction?: string | null;
  latestAnalystOverride?: string | null;
  reviewState?: "pending" | "approved" | "overridden";
}

export interface RunRow {
  id: string;
  incidentId: string;
  phase: string;
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  model: string | null;
  toolCalls: number;
  durationMs: number | null;
  verdict: unknown;
  classification: string | null;
  confidence: number | null;
  needsDeepDive: boolean | null;
  error: string | null;
}

export interface DecisionRow {
  id: string;
  incidentId: string;
  runId: string | null;
  decidedBy: string;
  decidedAt: Date;
  action: string;
  classificationOverride: string | null;
  note: string | null;
}

export interface AgentStep {
  kind: "tool_use" | "thought" | "verdict" | "error";
  detail: unknown;
}

export function isDemoMode(): boolean {
  return process.env.TRIAGE_DEMO_MODE === "1";
}

// --- DB-backed impl ---

async function dbListIncidents(): Promise<IncidentQueueRow[]> {
  const { getDb, incidents, triageRuns } = await import("@triage/db");
  const { desc, eq, sql } = await import("drizzle-orm");
  const db = getDb();
  const rows = await db
    .select({
      id: incidents.id,
      title: incidents.title,
      severity: incidents.severity,
      source: incidents.source,
      status: incidents.status,
      lastSeenAt: incidents.lastSeenAt,
      assignee: incidents.assignee,
      rawSnapshot: incidents.rawSnapshot,
      createdTimeUtc: incidents.createdTimeUtc,
      latestRunId: sql<string | null>`(SELECT id FROM ${triageRuns} WHERE ${eq(triageRuns.incidentId, incidents.id)} ORDER BY ${desc(triageRuns.startedAt)} LIMIT 1)`,
      latestClassification: sql<string | null>`(SELECT classification FROM ${triageRuns} WHERE ${eq(triageRuns.incidentId, incidents.id)} ORDER BY ${desc(triageRuns.startedAt)} LIMIT 1)`,
      latestConfidence: sql<number | null>`(SELECT confidence FROM ${triageRuns} WHERE ${eq(triageRuns.incidentId, incidents.id)} ORDER BY ${desc(triageRuns.startedAt)} LIMIT 1)`,
      latestNeedsDeepDive: sql<boolean | null>`(SELECT needs_deep_dive FROM ${triageRuns} WHERE ${eq(triageRuns.incidentId, incidents.id)} ORDER BY ${desc(triageRuns.startedAt)} LIMIT 1)`,
    })
    .from(incidents)
    .orderBy(desc(incidents.lastSeenAt))
    .limit(200);
  return rows as IncidentQueueRow[];
}

async function dbGetIncident(id: string): Promise<IncidentRow | null> {
  const { getDb, incidents } = await import("@triage/db");
  const { eq } = await import("drizzle-orm");
  const db = getDb();
  const [row] = await db.select().from(incidents).where(eq(incidents.id, id)).limit(1);
  return (row as IncidentRow | undefined) ?? null;
}

async function dbGetRuns(incidentId: string): Promise<RunRow[]> {
  const { getDb, triageRuns } = await import("@triage/db");
  const { desc, eq } = await import("drizzle-orm");
  const db = getDb();
  return (await db
    .select()
    .from(triageRuns)
    .where(eq(triageRuns.incidentId, incidentId))
    .orderBy(desc(triageRuns.startedAt))
    .limit(10)) as RunRow[];
}

async function dbGetDecisions(incidentId: string): Promise<DecisionRow[]> {
  const { getDb, decisions } = await import("@triage/db");
  const { desc, eq } = await import("drizzle-orm");
  const db = getDb();
  return (await db
    .select()
    .from(decisions)
    .where(eq(decisions.incidentId, incidentId))
    .orderBy(desc(decisions.decidedAt))
    .limit(20)) as DecisionRow[];
}

// --- Demo / Offline Sandbox impl (25 built-in realistic incidents) ---

function deriveRunId(incidentId: string): string {
  return `demo-${incidentId}`;
}

function severityRank(s: string): number {
  return { High: 3, Medium: 2, Low: 1, Informational: 0 }[s] ?? 0;
}

async function demoListIncidents(): Promise<IncidentQueueRow[]> {
  const decisionMap = await getLatestDecisionMap();
  const rows: IncidentQueueRow[] = SANDBOX_INCIDENTS.map((inc) => {
    const d = decisionMap.get(inc.id);
    const aiCls: Classification = inc.verdict.classification;
    let reviewState: "pending" | "approved" | "overridden" = "pending";
    if (d) {
      reviewState =
        d.classificationOverride && d.classificationOverride !== aiCls
          ? "overridden"
          : "approved";
    }
    return {
      id: inc.id,
      title: inc.title,
      severity: inc.severity,
      source: inc.source,
      status: deriveIncidentStatus(d),
      lastSeenAt: new Date(d?.decidedAt ?? inc.createdTimeUtc),
      assignee: d?.decidedBy ?? null,
      rawSnapshot: inc,
      createdTimeUtc: new Date(inc.createdTimeUtc),
      category: inc.category,
      categoryLabel: CATEGORY_LABELS[inc.category],
      latestRunId: deriveRunId(inc.id),
      latestClassification: inc.verdict.classification,
      latestConfidence: inc.verdict.confidence,
      latestNeedsDeepDive: inc.verdict.needsDeepDive,
      latestAnalystAction: d?.action ?? null,
      latestAnalystOverride: d?.classificationOverride ?? null,
      reviewState,
    };
  });

  rows.sort(
    (a, b) =>
      severityRank(b.severity) - severityRank(a.severity) ||
      b.createdTimeUtc.getTime() - a.createdTimeUtc.getTime(),
  );
  return rows;
}

async function demoGetIncident(id: string): Promise<IncidentRow | null> {
  const inc = getSandboxIncidentById(id);
  if (!inc) return null;
  const decisionMap = await getLatestDecisionMap();
  const d = decisionMap.get(id);
  return {
    id: inc.id,
    title: inc.title,
    severity: inc.severity,
    source: inc.source,
    status: deriveIncidentStatus(d),
    lastSeenAt: new Date(d?.decidedAt ?? inc.createdTimeUtc),
    assignee: d?.decidedBy ?? null,
    rawSnapshot: inc,
    createdTimeUtc: new Date(inc.createdTimeUtc),
    category: inc.category,
    categoryLabel: CATEGORY_LABELS[inc.category],
  };
}

async function demoGetRuns(incidentId: string): Promise<RunRow[]> {
  const inc = getSandboxIncidentById(incidentId);
  if (!inc) return [];
  const decisionMap = await getLatestDecisionMap();
  const d = decisionMap.get(incidentId);
  return [
    {
      id: deriveRunId(incidentId),
      incidentId,
      phase: "triage",
      status: deriveIncidentStatus(d),
      startedAt: new Date(Date.now() - inc.durationMs),
      finishedAt: new Date(),
      model: "claude-sonnet-4-6 (sandbox replay)",
      toolCalls: inc.toolCalls,
      durationMs: inc.durationMs,
      verdict: inc.verdict,
      classification: inc.verdict.classification,
      confidence: inc.verdict.confidence,
      needsDeepDive: inc.verdict.needsDeepDive,
      error: null,
    },
  ];
}

async function demoGetDecisions(incidentId: string): Promise<DecisionRow[]> {
  const rows = await getSandboxDecisionsForIncident(incidentId);
  return rows.map((d) => ({
    id: d.id,
    incidentId: d.incidentId,
    runId: d.runId,
    decidedBy: d.decidedBy,
    decidedAt: new Date(d.decidedAt),
    action: d.action,
    classificationOverride: d.classificationOverride,
    note: d.note,
  }));
}

export async function getReplaySteps(
  incidentId: string,
): Promise<AgentStep[] | null> {
  const inc = getSandboxIncidentById(incidentId);
  return inc?.steps ?? null;
}

export function runIdToIncidentId(runId: string): string | null {
  if (!runId.startsWith("demo-")) return null;
  return runId.slice("demo-".length);
}

// --- Dispatching ---

export async function listIncidents(): Promise<IncidentQueueRow[]> {
  return isDemoMode() ? demoListIncidents() : dbListIncidents();
}
export async function getIncident(id: string): Promise<IncidentRow | null> {
  return isDemoMode() ? demoGetIncident(id) : dbGetIncident(id);
}
export async function getRuns(incidentId: string): Promise<RunRow[]> {
  return isDemoMode() ? demoGetRuns(incidentId) : dbGetRuns(incidentId);
}
export async function getDecisions(
  incidentId: string,
): Promise<DecisionRow[]> {
  return isDemoMode() ? demoGetDecisions(incidentId) : dbGetDecisions(incidentId);
}
