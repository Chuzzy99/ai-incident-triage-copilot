import { notFound } from "next/navigation";
import Link from "next/link";
import RunStream from "./RunStream";
import DecisionPanel from "./DecisionPanel";
import { getIncident, getRuns, getDecisions } from "@/lib/data";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

const CLS_COLOR: Record<string, string> = {
  TruePositive: "text-tp",
  BenignPositive: "text-bp",
  FalsePositive: "text-fp",
  Undetermined: "text-deep",
};

export default async function IncidentPage({ params }: PageProps) {
  const { id: rawId } = await params;
  const id = decodeURIComponent(rawId);

  const incident = await getIncident(id);
  if (!incident) notFound();

  const runs = await getRuns(id);
  const latest = runs[0];

  const decisionRows = await getDecisions(id);
  const latestDecision = decisionRows[0];

  type Verdict = {
    classification: string;
    confidence: number;
    summary: string;
    evidence: { tool: string; query: string; observation: string }[];
    needsDeepDive: boolean;
    deepDivePlan: string[];
    recommendedActions: {
      action: string;
      target: string;
      rationale: string;
    }[];
  };
  const verdict = (latest?.verdict ?? null) as Verdict | null;
  const overriddenCls =
    latestDecision?.classificationOverride &&
    verdict &&
    latestDecision.classificationOverride !== verdict.classification
      ? latestDecision.classificationOverride
      : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-muted">
        <Link href="/" className="hover:text-text">
          ← Back to Incident Queue
        </Link>
        <Link href="/eval" className="hover:text-text">
          View /eval Dashboard →
        </Link>
      </div>

      <div className="grid grid-cols-12 gap-6">
        <div className="col-span-12 lg:col-span-8 space-y-6">
          <header className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-muted">
              <span className="font-mono">{incident.id}</span>
              {incident.categoryLabel && (
                <span className="px-2 py-0.5 rounded bg-panel border border-border text-text">
                  {incident.categoryLabel}
                </span>
              )}
            </div>
            <h1 className="text-xl font-semibold">{incident.title}</h1>
            <div className="text-xs text-muted">
              {incident.severity} · {incident.source} · status{" "}
              <span className="text-text">{incident.status}</span>
            </div>
          </header>

          {overriddenCls && verdict && (
            <div className="rounded-lg border border-deep/40 bg-deep/10 px-4 py-3 text-sm flex items-center justify-between">
              <div>
                <span className="font-semibold text-deep">Analyst Override Active:</span>{" "}
                AI predicted <span className="text-muted line-through">{verdict.classification}</span>{" "}
                → reclassified to{" "}
                <span className={`font-semibold ${CLS_COLOR[overriddenCls] ?? ""}`}>
                  {overriddenCls}
                </span>
              </div>
              <span className="text-xs text-muted">
                by {latestDecision?.decidedBy}
              </span>
            </div>
          )}

          {verdict ? (
            <section className="border border-border rounded-lg bg-panel p-4 space-y-4">
              <div className="flex items-baseline justify-between flex-wrap gap-2">
                <div>
                  <span className="text-xs uppercase tracking-wider text-muted">AI Verdict</span>
                  <div className={`text-lg font-semibold ${CLS_COLOR[verdict.classification] ?? ""}`}>
                    {verdict.classification}
                    <span className="ml-2 text-sm text-muted font-normal">
                      confidence {Math.round(verdict.confidence * 100)}%
                    </span>
                    {verdict.needsDeepDive && (
                      <span className="ml-2 text-xs px-2 py-0.5 rounded bg-deep/20 text-deep border border-deep/40 font-normal">
                        needs deep dive
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-xs text-muted">
                  {latest?.toolCalls} tool calls · {((latest?.durationMs ?? 0) / 1000).toFixed(1)}s
                </div>
              </div>
              <p className="text-sm leading-relaxed">{verdict.summary}</p>
              <div>
                <div className="text-xs uppercase tracking-wider text-muted mb-2">Evidence</div>
                <ul className="space-y-2">
                  {verdict.evidence.map((e, i) => (
                    <li key={i} className="text-sm border-l-2 border-border pl-3 space-y-0.5">
                      <div className="text-xs text-muted font-mono">{e.tool}</div>
                      <div>{e.observation}</div>
                    </li>
                  ))}
                </ul>
              </div>
              {verdict.needsDeepDive && verdict.deepDivePlan.length > 0 && (
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted mb-2">Proposed deep dive</div>
                  <ol className="list-decimal list-inside text-sm space-y-1">
                    {verdict.deepDivePlan.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              )}
              {verdict.recommendedActions.length > 0 && (
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted mb-2">Recommended actions</div>
                  <ul className="space-y-1 text-sm">
                    {verdict.recommendedActions.map((a, i) => (
                      <li key={i}>
                        <span className="text-deep font-mono text-xs">{a.action}</span>
                        <span className="text-muted"> ({a.target})</span>
                        <span className="text-muted"> — {a.rationale}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ) : (
            <section className="border border-border rounded-lg bg-panel p-4 text-sm text-muted">
              No verdict yet. The agent is running or hasn&apos;t started.
            </section>
          )}

          <section className="border border-border rounded-lg bg-panel p-4">
            <div className="text-xs uppercase tracking-wider text-muted mb-2">
              Agent reasoning {latest && latest.status === "running" ? "(live)" : ""}
            </div>
            {latest ? (
              <RunStream runId={latest.id} initialStatus={latest.status} />
            ) : (
              <div className="text-sm text-muted">No runs yet.</div>
            )}
          </section>
        </div>

        <aside className="col-span-12 lg:col-span-4 space-y-6">
          {latest && (
            <DecisionPanel
              incidentId={id}
              runId={latest.id}
              status={latest.status}
              aiClassification={latest.classification}
              aiConfidence={latest.confidence}
              currentOverride={latestDecision?.classificationOverride ?? null}
            />
          )}

          <section className="border border-border rounded-lg bg-panel p-4">
            <div className="text-xs uppercase tracking-wider text-muted mb-2">Recent runs</div>
            {runs.length === 0 ? (
              <div className="text-sm text-muted">None</div>
            ) : (
              <ul className="space-y-1 text-sm">
                {runs.map((r) => (
                  <li key={r.id} className="flex justify-between gap-3">
                    <span className="text-muted">{r.phase}</span>
                    <span>{r.classification ?? "—"}</span>
                    <span className="text-muted text-xs">{new Date(r.startedAt).toLocaleTimeString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border border-border rounded-lg bg-panel p-4">
            <div className="text-xs uppercase tracking-wider text-muted mb-2">Decision history</div>
            {decisionRows.length === 0 ? (
              <div className="text-sm text-muted">No analyst decisions yet</div>
            ) : (
              <ul className="space-y-3 text-sm">
                {decisionRows.map((d) => (
                  <li key={d.id} className="border-l-2 border-border pl-3 space-y-0.5">
                    <div>
                      <span className="text-deep font-medium">{d.action}</span>
                      {d.classificationOverride && (
                        <span className="text-text"> → {d.classificationOverride}</span>
                      )}
                    </div>
                    <div className="text-xs text-muted">
                      {d.decidedBy} · {new Date(d.decidedAt).toLocaleString()}
                    </div>
                    {d.note && <div className="text-xs text-muted italic">&ldquo;{d.note}&rdquo;</div>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
