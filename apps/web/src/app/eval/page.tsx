import { computeSandboxEvalReport } from "@/lib/sandbox-store";
import EvalDashboard from "./EvalDashboard";

export const dynamic = "force-dynamic";

export default async function EvalPage() {
  const report = await computeSandboxEvalReport();
  return <EvalDashboard initialReport={report} />;
}
