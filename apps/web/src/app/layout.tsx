import "./globals.css";
import type { ReactNode } from "react";
import Link from "next/link";
import { isDemoMode } from "@/lib/data";

export const metadata = {
  title: "SIEMTriage — AI Incident Triage Copilot",
  description: "SOC triage analyst console with Human-in-the-Loop eval",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const demo = isDemoMode();
  return (
    <html lang="en">
      <body>
        <div className="min-h-screen">
          <header className="border-b border-border bg-panel px-6 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Link href="/" className="font-semibold tracking-tight hover:text-white">
                SIEMTriage
              </Link>
              <span className="text-xs text-muted">AI SOC Copilot</span>
              {demo && (
                <span className="text-[11px] px-2 py-0.5 rounded-full border border-deep/40 bg-deep/15 text-deep font-medium">
                  Offline Sandbox · 25 incidents
                </span>
              )}
            </div>
            <nav className="flex items-center gap-5 text-sm">
              <Link href="/" className="text-muted hover:text-white transition-colors">
                Incident Queue
              </Link>
              <Link href="/eval" className="text-muted hover:text-white transition-colors">
                Eval Dashboard
              </Link>
            </nav>
          </header>
          <main className="px-6 py-6 max-w-[1440px] mx-auto">{children}</main>
        </div>
      </body>
    </html>
  );
}
