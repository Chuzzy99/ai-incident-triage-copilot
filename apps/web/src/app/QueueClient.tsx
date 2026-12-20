"use client";
import { useMemo, useState } from "react";
import Link from "next/link";

export interface SerializableQueueRow {
  id: string;
  title: string;
  severity: string;
  source: string;
  status: string;
  lastSeenAt: string;
  category?: string;
  categoryLabel?: string;
  latestClassification: string | null;
  latestConfidence: number | null;
  latestNeedsDeepDive: boolean | null;
  latestAnalystAction?: string | null;
  latestAnalystOverride?: string | null;
  reviewState?: "pending" | "approved" | "overridden";
}

const SEVERITY_PILL: Record<string, string> = {
  High: "bg-tp/15 text-tp border-tp/40",
  Medium: "bg-deep/15 text-deep border-deep/40",
  Low: "bg-bp/15 text-bp border-bp/40",
  Informational: "bg-muted/15 text-muted border-muted/40",
};

const STATUS_PILL: Record<string, string> = {
  queued: "bg-muted/15 text-muted",
  running: "bg-deep/15 text-deep",
  awaiting_decision: "bg-deep/20 text-deep",
  closed: "bg-bp/15 text-bp",
  escalated: "bg-tp/15 text-tp",
  error: "bg-tp/25 text-tp",
};

const CLS_COLOR: Record<string, string> = {
  TruePositive: "text-tp",
  BenignPositive: "text-bp",
  FalsePositive: "text-fp",
  Undetermined: "text-deep",
};

const CATEGORIES = [
  { key: "all", label: "All categories" },
  { key: "brute_force", label: "Brute-Force Logins" },
  { key: "impossible_travel", label: "Impossible Travel" },
  { key: "privilege_escalation", label: "Privilege Escalation" },
  { key: "phishing_payload", label: "Phishing Payloads" },
  { key: "benign_false_positive", label: "Benign False Positives" },
];

export default function QueueClient({
  rows,
  demoMode,
}: {
  rows: SerializableQueueRow[];
  demoMode: boolean;
}) {
  const [cat, setCat] = useState("all");
  const [query, setQuery] = useState("");
  const [reviewFilter, setReviewFilter] = useState<"all" | "pending" | "approved" | "overridden">("all");

  const stats = useMemo(() => {
    const pending = rows.filter((r) => (r.reviewState ?? "pending") === "pending").length;
    const approved = rows.filter((r) => r.reviewState === "approved").length;
    const overridden = rows.filter((r) => r.reviewState === "overridden").length;
    const highSev = rows.filter((r) => r.severity === "High").length;
    return { total: rows.length, pending, approved, overridden, highSev };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (cat !== "all" && r.category !== cat) return false;
      if (reviewFilter !== "all" && (r.reviewState ?? "pending") !== reviewFilter) return false;
      if (q && !r.title.toLowerCase().includes(q) && !r.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, cat, query, reviewFilter]);

  return (
    <div className="space-y-5">
      {demoMode && (
        <div className="rounded-lg border border-deep/40 bg-deep/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div>
            <span className="font-semibold text-deep">Demo / Offline Sandbox Mode</span>
            <span className="text-muted ml-2">
              Running locally with 25 realistic security incidents — no Azure, Sentinel, Postgres, or Redis required.
            </span>
          </div>
          <Link
            href="/eval"
            className="text-xs px-3 py-1.5 rounded border border-deep/50 bg-deep/15 text-deep hover:bg-deep/25 font-medium"
          >
            Open Live /eval Dashboard →
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Incident Queue</h1>
          <p className="text-xs text-muted mt-0.5">
            Click any incident to inspect AI evidence, stream reasoning, and approve or override the verdict.
          </p>
        </div>
        <div className="text-xs text-muted">
          Showing <span className="text-text font-medium">{filtered.length}</span> of {rows.length} incidents
        </div>
      </div>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="border border-border rounded-lg bg-panel p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">Total Incidents</div>
          <div className="text-2xl font-semibold mt-1">{stats.total}</div>
          <div className="text-xs text-muted mt-0.5">{stats.highSev} High severity</div>
        </div>
        <div className="border border-border rounded-lg bg-panel p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">Awaiting Review</div>
          <div className="text-2xl font-semibold mt-1 text-deep">{stats.pending}</div>
          <div className="text-xs text-muted mt-0.5">Ready for analyst decision</div>
        </div>
        <div className="border border-border rounded-lg bg-panel p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">Approved (AI)</div>
          <div className="text-2xl font-semibold mt-1 text-fp">{stats.approved}</div>
          <div className="text-xs text-muted mt-0.5">Agreed with AI verdict</div>
        </div>
        <div className="border border-border rounded-lg bg-panel p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">Overridden</div>
          <div className="text-2xl font-semibold mt-1 text-tp">{stats.overridden}</div>
          <div className="text-xs text-muted mt-0.5">Reclassified by analyst</div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setCat(c.key)}
              className={`px-2.5 py-1 rounded text-xs border transition-colors ${
                cat === c.key
                  ? "border-text/40 bg-text/10 text-text font-medium"
                  : "border-border text-muted hover:text-text bg-panel"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={reviewFilter}
            onChange={(e) => setReviewFilter(e.target.value as typeof reviewFilter)}
            className="text-xs bg-panel border border-border rounded px-2.5 py-1.5 text-text outline-none"
          >
            <option value="all">All review states</option>
            <option value="pending">Pending review</option>
            <option value="approved">Approved</option>
            <option value="overridden">Overridden</option>
          </select>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title or ID…"
            className="text-xs bg-panel border border-border rounded px-2.5 py-1.5 text-text outline-none focus:border-muted w-48"
          />
        </div>
      </div>

      <div className="border border-border rounded-lg overflow-x-auto bg-panel">
        <table className="w-full text-sm">
          <thead className="bg-bg/40 text-muted text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-2 font-medium">Severity</th>
              <th className="text-left px-4 py-2 font-medium">Incident</th>
              <th className="text-left px-4 py-2 font-medium">Category</th>
              <th className="text-left px-4 py-2 font-medium">Source</th>
              <th className="text-left px-4 py-2 font-medium">AI Verdict</th>
              <th className="text-left px-4 py-2 font-medium">Analyst Review</th>
              <th className="text-left px-4 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  No incidents match the current filters.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id} className="border-t border-border hover:bg-bg/30 transition-colors">
                  <td className="px-4 py-2.5">
                    <span className={`inline-block px-2 py-0.5 rounded text-xs border ${SEVERITY_PILL[r.severity] ?? ""}`}>
                      {r.severity}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <Link href={`/incidents/${encodeURIComponent(r.id)}`} className="hover:underline font-medium">
                      {r.title}
                    </Link>
                    <div className="text-xs text-muted font-mono">{r.id}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-muted whitespace-nowrap">
                    {r.categoryLabel ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-muted">{r.source}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {r.latestClassification ? (
                      <span className={CLS_COLOR[r.latestClassification] ?? ""}>
                        {r.latestClassification}
                        {r.latestConfidence != null ? (
                          <span className="text-xs text-muted ml-1">
                            {Math.round(r.latestConfidence * 100)}%
                          </span>
                        ) : null}
                        {r.latestNeedsDeepDive && (
                          <span className="text-[11px] text-deep ml-1">· deep</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                    {r.reviewState === "overridden" && r.latestAnalystOverride ? (
                      <span className="px-2 py-0.5 rounded border border-deep/40 bg-deep/15 text-deep">
                        Override → {r.latestAnalystOverride}
                      </span>
                    ) : r.reviewState === "approved" ? (
                      <span className="px-2 py-0.5 rounded border border-fp/40 bg-fp/10 text-fp">
                        Approved
                      </span>
                    ) : (
                      <span className="text-muted">Pending</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-block px-2 py-0.5 rounded text-xs ${STATUS_PILL[r.status] ?? ""}`}>
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
