import { isDemoMode, listIncidents } from "@/lib/data";
import QueueClient, { type SerializableQueueRow } from "./QueueClient";

export const dynamic = "force-dynamic";

export default async function QueuePage() {
  const rows = await listIncidents();
  const serializable: SerializableQueueRow[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    severity: r.severity,
    source: r.source,
    status: r.status,
    lastSeenAt: r.lastSeenAt.toISOString(),
    category: r.category,
    categoryLabel: r.categoryLabel,
    latestClassification: r.latestClassification,
    latestConfidence: r.latestConfidence,
    latestNeedsDeepDive: r.latestNeedsDeepDive,
    latestAnalystAction: r.latestAnalystAction ?? null,
    latestAnalystOverride: r.latestAnalystOverride ?? null,
    reviewState: r.reviewState ?? "pending",
  }));

  return <QueueClient rows={serializable} demoMode={isDemoMode()} />;
}
