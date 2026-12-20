import { NextResponse } from "next/server";
import { computeSandboxEvalReport } from "@/lib/sandbox-store";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const report = await computeSandboxEvalReport();
  return NextResponse.json(report);
}
