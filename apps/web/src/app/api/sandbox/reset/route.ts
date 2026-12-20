import { NextResponse } from "next/server";
import { computeSandboxEvalReport, resetSandboxState } from "@/lib/sandbox-store";

export const dynamic = "force-dynamic";

export async function POST(): Promise<Response> {
  await resetSandboxState();
  const report = await computeSandboxEvalReport();
  return NextResponse.json({ ok: true, eval: report });
}
