"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { LiveEvalReport, EvalCaseRow } from "@/lib/sandbox-store";
import type { Classification } from "@/lib/sandbox-data";

const LABELS: Classification[] = [
  "TruePositive",
  "BenignPositive",
  "FalsePositive",
  "Undetermined",
];

const CLS_COLOR: Record<string, string> = {
  TruePositive: "text-tp",
  BenignPositive: "text-bp",
  FalsePositive: "text-fp",
  Undetermined: "text-deep",
};

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtDelta(liveVal: number, baseVal: number, suffix = "%", invertGood = false): {
  text: string;
  color: string;
} | null {
  const diff = liveVal - baseVal;
  if (Math.abs(diff) < 0.05) return null;
  const sign = diff > 0 ? "+" : "";
  const isGood = invertGood ? diff < 0 : diff > 0;
  return {
    text: `${sign}${diff.toFixed(1)}${suffix} vs AI baseline`,
    color: isGood ? "text-fp" : "text-deep",
  };
}

export default function EvalDashboard({
  initialReport,
}: {
  initialReport: LiveEvalReport;
}) {
  const [report, setReport] = useState<LiveEvalReport>(initialReport);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [reviewFilter, setReviewFilter] = useState<"all" | "pending" | "approved" | "overridden" | "mismatch">("all");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const b = report.baseline;
  const l = report.live;
  const prog = report.reviewProgress;

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.cases.filter((c) => {
      if (categoryFilter !== "all" && c.category !== categoryFilter) return false;
      if (reviewFilter === "mismatch" && c.agreed) return false;
      if (
        reviewFilter !== "all" &&
        reviewFilter !== "mismatch" &&
        c.reviewState !== reviewFilter
      ) {
        return false;
      }
      if (q && !c.title.toLowerCase().includes(q) && !c.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [report.cases, categoryFilter, reviewFilter, search]);

  const applyDecision = async (
    c: EvalCaseRow,
    classificationOverride: Classification,
    note?: string,
  ) => {
    setBusyId(c.id);
    setToast(null);
    try {
      const action =
        classificationOverride === "TruePositive" ? "escalate" : "close";
      const res = await fetch(`/api/incidents/${encodeURIComponent(c.id)}/decide`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          runId: `demo-${c.id}`,
          action,
          classificationOverride,
          note: note ?? (classificationOverride === c.aiClassification ? "Approved on /eval dashboard" : `Reclassified from ${c.aiClassification} to ${classificationOverride} on /eval dashboard`),
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const data = (await res.json()) as { eval: LiveEvalReport };
      setReport(data.eval);
      const changed = classificationOverride !== c.aiClassification;
      setToast(
        changed
          ? `Overrode ${c.id}: ${c.aiClassification} → ${classificationOverride}. Metrics updated live.`
          : `Approved AI verdict for ${c.id} (${c.aiClassification}). Metrics updated live.`,
      );
    } catch (err) {
      setToast(`Error saving decision: ${String(err)}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setToast(null);
    try {
      const res = await fetch("/api/sandbox/reset", { method: "POST" });
      if (!res.ok) throw new Error(await res.text());
      const data = (await res.json()) as { eval: LiveEvalReport };
      setReport(data.eval);
      setToast("Sandbox reset to baseline AI triage decisions.");
    } catch (err) {
      setToast(`Error resetting sandbox: ${String(err)}`);
    } finally {
      setResetting(false);
    }
  };

  const mtttDelta = fmtDelta(l.mtttSeconds, b.mtttSeconds, "s", true);
  const fprDelta = fmtDelta(l.fpReductionRate * 100, b.fpReductionRate * 100);
  const precDelta = fmtDelta(l.precision * 100, b.precision * 100);
  const recDelta = fmtDelta(l.recall * 100, b.recall * 100);
  const accDelta = fmtDelta(l.accuracy * 100, b.accuracy * 100);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Evaluation &amp; Human-in-the-Loop Dashboard</h1>
          <p className="text-sm text-muted mt-1">
            Live quality, safety-gate, and efficiency metrics across 25 offline sandbox incidents. Approve or reclassify any row below (or from an incident detail page) to watch KPIs recalculate instantly.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="text-xs px-3 py-1.5 rounded border border-border bg-panel hover:text-white text-muted"
          >
            ← Incident Queue
          </Link>
          <button
            type="button"
            onClick={handleReset}
            disabled={resetting}
            className="text-xs px-3 py-1.5 rounded border border-deep/40 bg-deep/10 text-deep hover:bg-deep/20 disabled:opacity-50"
          >
            {resetting ? "Resetting…" : "Reset Sandbox"}
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-lg border border-fp/40 bg-fp/10 px-4 py-2 text-xs text-fp">
          {toast}
        </div>
      )}

      {/* Primary KPI Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <Stat
          label="MTTT (AI + HITL)"
          value={`${l.mtttSeconds.toFixed(1)}s`}
          sub={`vs ${(l.manualBaselineMtttSeconds / 60).toFixed(1)}m manual (−${l.mtttReductionPct.toFixed(1)}%)`}
          delta={mtttDelta}
          tone="good"
        />
        <Stat
          label="FP Reduction Rate"
          value={pct(l.fpReductionRate)}
          sub={`${l.clearedNonTps}/${l.realNonTps} non-TPs cleared`}
          delta={fprDelta}
          tone={l.fpReductionRate >= 0.9 ? "good" : "warn"}
        />
        <Stat
          label="Precision (TP)"
          value={pct(l.precision)}
          sub={`${l.truePositives} TP · ${l.falsePositives} FP`}
          delta={precDelta}
          tone={l.precision >= 0.9 ? "good" : "warn"}
        />
        <Stat
          label="Recall (TP)"
          value={pct(l.recall)}
          sub={`${l.truePositives}/${l.realTps} real TPs caught`}
          delta={recDelta}
          tone={l.recall >= 0.9 ? "good" : "warn"}
        />
        <Stat
          label="Accuracy / F1"
          value={pct(l.accuracy)}
          sub={`${l.agreed}/${l.total} exact · F1 ${pct(l.f1)}`}
          delta={accDelta}
        />
        <Stat
          label="Dangerous Auto-Closes"
          value={`${l.dangerousAutoCloses}`}
          sub={`${l.autoCloseCandidates} auto-close eligible (must be 0)`}
          tone={l.dangerousAutoCloses > 0 ? "bad" : "good"}
        />
      </section>

      {/* HITL Review Progress Bar */}
      <section className="border border-border rounded-lg bg-panel p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="uppercase tracking-wider text-muted">
            Human-in-the-Loop Review Progress
          </div>
          <div className="flex items-center gap-4 text-muted">
            <span>
              Pending: <strong className="text-deep">{prog.pending}</strong>
            </span>
            <span>
              Approved: <strong className="text-fp">{prog.approved}</strong>
            </span>
            <span>
              Overridden: <strong className="text-tp">{prog.overridden}</strong>
            </span>
            <span>
              Override rate:{" "}
              <strong className="text-text">{pct(prog.overrideRate)}</strong>
            </span>
          </div>
        </div>
        <div className="w-full h-2.5 rounded-full bg-bg overflow-hidden flex">
          <div
            className="bg-fp h-full transition-all duration-300"
            style={{ width: `${(prog.approved / Math.max(1, prog.total)) * 100}%` }}
            title={`Approved: ${prog.approved}`}
          />
          <div
            className="bg-tp h-full transition-all duration-300"
            style={{ width: `${(prog.overridden / Math.max(1, prog.total)) * 100}%` }}
            title={`Overridden: ${prog.overridden}`}
          />
        </div>
      </section>

      {/* Confusion Matrix + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 border border-border rounded-lg bg-panel p-4 overflow-x-auto">
          <div className="flex items-center justify-between mb-3">
            <div className="text-xs uppercase tracking-wider text-muted">
              Confusion Matrix (rows = ground truth, cols = effective verdict)
            </div>
            <span className="text-[11px] text-muted">
              FN rate: <strong className={l.benignFalseNegatives > 0 ? "text-tp" : "text-fp"}>{l.realTps > 0 ? pct(l.benignFalseNegatives / l.realTps) : "—"}</strong>
            </span>
          </div>
          <table className="w-full text-xs font-mono">
            <thead>
              <tr>
                <th className="text-left pr-3 pb-2 text-muted">truth ↓ / eff →</th>
                {LABELS.map((col) => (
                  <th key={col} className="text-right px-2 pb-2 text-muted">
                    {col.replace("Positive", "Pos").replace("Undetermined", "Undet")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {LABELS.map((t) => (
                <tr key={t} className="border-t border-border/60">
                  <td className="text-muted pr-3 py-2">{t}</td>
                  {LABELS.map((p) => {
                    const n = l.confusionMatrix[t]?.[p] ?? 0;
                    const diag = t === p;
                    const dangerous =
                      t === "TruePositive" &&
                      (p === "FalsePositive" || p === "BenignPositive");
                    return (
                      <td
                        key={p}
                        className={`text-right px-2 py-2 ${
                          diag && n > 0
                            ? "text-fp font-semibold bg-fp/10"
                            : dangerous && n > 0
                              ? "text-tp font-semibold bg-tp/15"
                              : n > 0
                                ? "text-deep bg-deep/10"
                                : "text-muted/50"
                        }`}
                      >
                        {n}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="lg:col-span-6 border border-border rounded-lg bg-panel p-4 overflow-x-auto">
          <div className="text-xs uppercase tracking-wider text-muted mb-3">
            Performance by Incident Category
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-muted">
                <th className="text-left pb-2">Category</th>
                <th className="text-right pb-2">Agreed</th>
                <th className="text-right pb-2">Precision</th>
                <th className="text-right pb-2">Recall</th>
                <th className="text-right pb-2">FP Red.</th>
                <th className="text-right pb-2">HITL</th>
              </tr>
            </thead>
            <tbody>
              {report.categories.map((cat) => (
                <tr key={cat.category} className="border-t border-border/60">
                  <td className="py-2 font-medium">{cat.label}</td>
                  <td className="py-2 text-right font-mono">
                    {cat.agreed}/{cat.total}
                  </td>
                  <td className="py-2 text-right font-mono text-muted">
                    {pct(cat.precision)}
                  </td>
                  <td className="py-2 text-right font-mono text-muted">
                    {pct(cat.recall)}
                  </td>
                  <td className="py-2 text-right font-mono text-muted">
                    {pct(cat.fpReductionRate)}
                  </td>
                  <td className="py-2 text-right font-mono">
                    {cat.overridden > 0 ? (
                      <span className="text-deep">{cat.overridden} ovr</span>
                    ) : cat.approved > 0 ? (
                      <span className="text-fp">{cat.approved} ok</span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* Cases Table with Inline HITL Override */}
      <section className="border border-border rounded-lg bg-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs uppercase tracking-wider text-muted">
            Interactive Evaluation Cases ({filteredCases.length}/{report.cases.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="text-xs bg-bg border border-border rounded px-2 py-1 text-text outline-none"
            >
              <option value="all">All categories</option>
              {report.categories.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={reviewFilter}
              onChange={(e) =>
                setReviewFilter(e.target.value as typeof reviewFilter)
              }
              className="text-xs bg-bg border border-border rounded px-2 py-1 text-text outline-none"
            >
              <option value="all">All cases</option>
              <option value="mismatch">Mismatches / FN only</option>
              <option value="pending">Pending review</option>
              <option value="approved">Approved</option>
              <option value="overridden">Overridden</option>
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search incident…"
              className="text-xs bg-bg border border-border rounded px-2 py-1 text-text outline-none w-44"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted border-b border-border">
              <tr>
                <th className="text-left py-2 pr-3">Incident</th>
                <th className="text-left py-2 pr-3">Category</th>
                <th className="text-left py-2 pr-3">Ground Truth</th>
                <th className="text-left py-2 pr-3">AI Prediction</th>
                <th className="text-left py-2 pr-3">Effective (HITL)</th>
                <th className="text-left py-2 pr-3">Outcome</th>
                <th className="text-right py-2">Analyst Override / Approve</th>
              </tr>
            </thead>
            <tbody>
              {filteredCases.map((c) => (
                <tr
                  key={c.id}
                  className={`border-t border-border/60 hover:bg-bg/30 ${
                    c.falseNegative ? "bg-tp/5" : ""
                  }`}
                >
                  <td className="py-2 pr-3">
                    <Link
                      href={`/incidents/${encodeURIComponent(c.id)}`}
                      className="font-medium hover:underline text-text"
                    >
                      {c.title}
                    </Link>
                    <div className="text-[11px] text-muted font-mono">
                      {c.id} · {(c.effectiveDurationMs / 1000).toFixed(1)}s
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-muted whitespace-nowrap">
                    {c.categoryLabel}
                  </td>
                  <td className={`py-2 pr-3 whitespace-nowrap ${CLS_COLOR[c.truthClassification] ?? ""}`}>
                    {c.truthClassification}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span className={CLS_COLOR[c.aiClassification] ?? ""}>
                      {c.aiClassification}
                    </span>
                    <span className="text-muted ml-1">
                      {Math.round(c.aiConfidence * 100)}%
                    </span>
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <span className={`font-medium ${CLS_COLOR[c.effectiveClassification] ?? ""}`}>
                      {c.effectiveClassification}
                    </span>
                    {c.reviewState === "overridden" && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-deep/15 text-deep border border-deep/40">
                        override
                      </span>
                    )}
                    {c.reviewState === "approved" && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-fp/10 text-fp border border-fp/40">
                        approved
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {c.falseNegative ? (
                      <span className="text-tp font-semibold">FN</span>
                    ) : c.agreed ? (
                      <span className="text-fp font-medium">ok</span>
                    ) : (
                      <span className="text-deep font-medium">miss</span>
                    )}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <select
                        disabled={busyId === c.id}
                        value={c.effectiveClassification}
                        onChange={(e) =>
                          void applyDecision(c, e.target.value as Classification)
                        }
                        className="bg-bg border border-border rounded px-1.5 py-1 text-[11px] text-text outline-none"
                        aria-label={`Reclassify ${c.id}`}
                      >
                        {LABELS.map((lab) => (
                          <option key={lab} value={lab}>
                            {lab}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void applyDecision(c, c.aiClassification)}
                        className="px-2 py-1 rounded border border-fp/40 text-fp hover:bg-fp/10 disabled:opacity-50 text-[11px]"
                        title="Approve AI verdict"
                      >
                        Approve
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  delta,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: { text: string; color: string } | null;
  tone?: "good" | "warn" | "bad";
}) {
  const color =
    tone === "bad"
      ? "text-tp"
      : tone === "warn"
        ? "text-deep"
        : tone === "good"
          ? "text-fp"
          : "text-text";
  return (
    <div className="border border-border rounded-lg bg-panel p-4 flex flex-col justify-between">
      <div className="text-[11px] uppercase tracking-wider text-muted">
        {label}
      </div>
      <div className={`text-2xl font-semibold mt-1 ${color}`}>{value}</div>
      {sub && <div className="text-[11px] text-muted mt-1">{sub}</div>}
      {delta && (
        <div className={`text-[11px] font-medium mt-1 ${delta.color}`}>
          {delta.text}
        </div>
      )}
    </div>
  );
}
