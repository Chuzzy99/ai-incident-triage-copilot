import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/data";
import {
  computeSandboxEvalReport,
  isValidClassification,
  recordSandboxDecision,
  type DecisionAction,
} from "@/lib/sandbox-store";

interface Body {
  runId?: string;
  action: DecisionAction;
  note?: string;
  classificationOverride?: string | null;
  reviewDurationMs?: number;
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id: rawId } = await ctx.params;
  const id = decodeURIComponent(rawId);
  const user = await getCurrentUser();
  if (!user.isAnalyst) return new NextResponse("forbidden", { status: 403 });

  const body = (await req.json()) as Body;
  if (!body.action) return new NextResponse("action required", { status: 400 });

  if (
    body.classificationOverride !== undefined &&
    body.classificationOverride !== null &&
    body.classificationOverride !== "" &&
    !isValidClassification(body.classificationOverride)
  ) {
    return new NextResponse("invalid classificationOverride", { status: 400 });
  }

  const normalizedOverride =
    body.classificationOverride && isValidClassification(body.classificationOverride)
      ? body.classificationOverride
      : null;

  if (isDemoMode()) {
    const decision = await recordSandboxDecision({
      incidentId: id,
      runId: body.runId ?? `demo-${id}`,
      decidedBy: user.email,
      action: body.action,
      classificationOverride: normalizedOverride,
      note: body.note ?? null,
      reviewDurationMs: body.reviewDurationMs,
    });
    const report = await computeSandboxEvalReport();
    return NextResponse.json({ ok: true, demo: true, decision, eval: report });
  }

  const { getDb, incidents, decisions } = await import("@triage/db");
  const { getTriageQueue } = await import("@triage/queue");
  const { eq } = await import("drizzle-orm");
  const db = getDb();
  await db.insert(decisions).values({
    incidentId: id,
    runId: body.runId,
    decidedBy: user.email,
    action: body.action,
    note: body.note,
    classificationOverride: normalizedOverride,
  });

  let newStatus: "closed" | "running" | "escalated" | "awaiting_decision" = "awaiting_decision";
  if (body.action === "close") newStatus = "closed";
  else if (body.action === "escalate") newStatus = "escalated";
  else if (body.action === "proceed_deep_dive") newStatus = "running";

  await db.update(incidents).set({ status: newStatus }).where(eq(incidents.id, id));
  if (body.action === "proceed_deep_dive") {
    await getTriageQueue().add("deep_dive", { incidentId: id, phase: "deep_dive" });
  }

  return NextResponse.json({ ok: true });
}
