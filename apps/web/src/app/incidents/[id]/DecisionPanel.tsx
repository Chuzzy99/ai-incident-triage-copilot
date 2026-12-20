"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type Action = "close" | "proceed_deep_dive" | "reassign" | "escalate";
type Classification = "TruePositive" | "BenignPositive" | "FalsePositive" | "Undetermined";

const CLASSIFICATIONS: { value: Classification; label: string; color: string }[] = [
  { value: "TruePositive", label: "TruePositive", color: "text-tp border-tp/40 bg-tp/10" },
  { value: "BenignPositive", label: "BenignPositive", color: "text-bp border-bp/40 bg-bp/10" },
  { value: "FalsePositive", label: "FalsePositive", color: "text-fp border-fp/40 bg-fp/10" },
  { value: "Undetermined", label: "Undetermined", color: "text-deep border-deep/40 bg-deep/10" },
];

export default function DecisionPanel({
  incidentId,
  runId,
  status,
  aiClassification,
  aiConfidence,
  currentOverride,
}: {
  incidentId: string;
  runId: string;
  status: string;
  aiClassification: string | null;
  aiConfidence: number | null;
  currentOverride?: string | null;
}) {
  const router = useRouter();
  const initialOverride =
    currentOverride && currentOverride !== aiClassification ? currentOverride : aiClassification ?? "Undetermined";
  const [selectedCls, setSelectedCls] = useState<string>(initialOverride);
  const [note, setNote] = useState("");
  const [busy, startTransition] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const isOverride = aiClassification !== null && selectedCls !== aiClassification;

  const submit = (action: Action, overrideValue?: string | null) => {
    setErr(null);
    setSavedMsg(null);
    startTransition(async () => {
      const res = await fetch(`/api/incidents/${encodeURIComponent(incidentId)}/decide`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          runId,
          action,
          note: note || undefined,
          classificationOverride: overrideValue ?? undefined,
        }),
      });
      if (!res.ok) {
        setErr(await res.text());
        return;
      }
      if (overrideValue && overrideValue !== aiClassification) {
        setSavedMsg(`Reclassified AI verdict to ${overrideValue}.`);
      } else if (action === "close") {
        setSavedMsg("Approved AI verdict and closed incident.");
      } else {
        setSavedMsg(`Recorded decision: ${action.replaceAll("_", " ")}.`);
      }
      setNote("");
      router.refresh();
    });
  };

  return (
    <section className="border border-border rounded-lg bg-panel p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-xs uppercase tracking-wider text-muted">
          Human-in-the-Loop Decision
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded bg-bg border border-border text-muted">
          {status}
        </span>
      </div>

      {aiClassification && (
        <div className="rounded border border-border bg-bg/50 p-3 text-xs space-y-1">
          <div className="text-muted">AI recommendation</div>
          <div className="flex items-baseline justify-between">
            <span className="font-semibold text-text text-sm">{aiClassification}</span>
            {aiConfidence != null && (
              <span className="text-muted">{Math.round(aiConfidence * 100)}% confidence</span>
            )}
          </div>
          {currentOverride && currentOverride !== aiClassification && (
            <div className="text-deep pt-1">
              Active analyst override: <span className="font-semibold">{currentOverride}</span>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2">
        <div className="text-xs text-muted">
          Reclassify verdict (optional override)
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {CLASSIFICATIONS.map((c) => {
            const active = selectedCls === c.value;
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => setSelectedCls(c.value)}
                className={`px-2 py-1.5 rounded text-xs border text-left transition-colors ${
                  active
                    ? c.color + " font-medium"
                    : "border-border text-muted hover:text-text hover:border-muted/60 bg-bg/40"
                }`}
              >
                {c.label}
                {c.value === aiClassification && (
                  <span className="ml-1 opacity-70">(AI)</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Analyst rationale (optional, recorded in audit trail)"
        className="w-full text-sm bg-bg/60 border border-border rounded p-2 outline-none focus:border-muted resize-none"
        rows={3}
      />

      <div className="space-y-2">
        {isOverride ? (
          <button
            type="button"
            onClick={() =>
              submit(
                selectedCls === "TruePositive" ? "escalate" : "close",
                selectedCls,
              )
            }
            disabled={busy}
            className="w-full px-3 py-2 rounded border border-deep/60 bg-deep/15 text-deep hover:bg-deep/25 disabled:opacity-50 text-sm font-medium transition-colors"
          >
            Override AI → {selectedCls}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => submit("close", aiClassification)}
            disabled={busy}
            className="w-full px-3 py-2 rounded border border-fp/50 bg-fp/15 text-fp hover:bg-fp/25 disabled:opacity-50 text-sm font-medium transition-colors"
          >
            Approve AI Verdict ({aiClassification ?? "close"})
          </button>
        )}

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => submit("proceed_deep_dive", isOverride ? selectedCls : null)}
            disabled={busy}
            className="px-2 py-1.5 rounded border border-deep/40 text-deep hover:bg-deep/10 disabled:opacity-50 text-xs"
          >
            Deep dive
          </button>
          <button
            type="button"
            onClick={() => submit("escalate", isOverride ? selectedCls : "TruePositive")}
            disabled={busy}
            className="px-2 py-1.5 rounded border border-tp/40 text-tp hover:bg-tp/10 disabled:opacity-50 text-xs"
          >
            Escalate
          </button>
          <button
            type="button"
            onClick={() => submit("reassign", null)}
            disabled={busy}
            className="px-2 py-1.5 rounded border border-muted/40 text-muted hover:bg-muted/10 disabled:opacity-50 text-xs"
          >
            Reassign
          </button>
        </div>
      </div>

      {err && <div className="text-xs text-tp">{err}</div>}
      {savedMsg && (
        <div className="text-xs rounded border border-fp/40 bg-fp/10 text-fp p-2.5 space-y-1">
          <div>{savedMsg}</div>
          <Link href="/eval" className="underline hover:text-white inline-block">
            View live MTTT, Precision/Recall & FP reduction on /eval →
          </Link>
        </div>
      )}
    </section>
  );
}
