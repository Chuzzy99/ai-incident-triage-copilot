/**
 * Standalone Demo / Offline Sandbox dataset: 25 realistic security incidents
 * across 5 categories so anyone can evaluate the full triage UI, SSE reasoning
 * stream, HITL analyst override workflow, and /eval dashboard without live
 * Azure, Microsoft Sentinel, Postgres, or Redis credentials.
 */

export type Classification =
  | "TruePositive"
  | "BenignPositive"
  | "FalsePositive"
  | "Undetermined";

export type IncidentCategory =
  | "brute_force"
  | "impossible_travel"
  | "privilege_escalation"
  | "phishing_payload"
  | "benign_false_positive";

export const CATEGORY_LABELS: Record<IncidentCategory, string> = {
  brute_force: "Brute-Force Logins",
  impossible_travel: "Impossible Travel",
  privilege_escalation: "Privilege Escalation",
  phishing_payload: "Phishing Payloads",
  benign_false_positive: "Benign False Positives",
};

export interface SandboxVerdict {
  classification: Classification;
  confidence: number;
  summary: string;
  needsDeepDive: boolean;
  deepDivePlan: string[];
  evidence: { tool: string; query: string; observation: string }[];
  recommendedActions: { action: string; target: string; rationale: string }[];
}

export interface SandboxStep {
  kind: "tool_use" | "thought" | "verdict" | "error";
  detail: unknown;
}

export interface SandboxIncident {
  id: string;
  title: string;
  severity: "High" | "Medium" | "Low" | "Informational";
  source: "Sentinel" | "DefenderXDR";
  category: IncidentCategory;
  createdTimeUtc: string;
  description: string;
  tactics: string[];
  techniques: string[];
  truthClassification: Classification;
  truthRationale: string;
  /** Simulated manual Tier-1 triage baseline duration (ms) for MTTT comparison */
  manualTriageBaselineMs: number;
  /** Simulated AI agent triage duration (ms) */
  durationMs: number;
  toolCalls: number;
  entities: { kind: string; value: string; attributes?: Record<string, string> }[];
  verdict: SandboxVerdict;
  steps: SandboxStep[];
}

function makeSteps(
  inc: {
    id: string;
    entities: { kind: string; value: string }[];
    kql: string;
    thought1: string;
    thought2: string;
    classification: Classification;
    confidence: number;
  },
): SandboxStep[] {
  const firstAcct = inc.entities.find((e) => e.kind === "account")?.value;
  const firstIp = inc.entities.find((e) => e.kind === "ip")?.value;
  const steps: SandboxStep[] = [
    {
      kind: "tool_use",
      detail: { name: "get_incident_details", input: { incidentId: inc.id } },
    },
    { kind: "thought", detail: inc.thought1 },
  ];
  if (firstIp) {
    steps.push({
      kind: "tool_use",
      detail: { name: "enrich_ip_reputation", input: { ip: firstIp } },
    });
  }
  if (firstAcct) {
    steps.push({
      kind: "tool_use",
      detail: { name: "get_user_risk_profile", input: { upn: firstAcct } },
    });
  }
  steps.push({
    kind: "tool_use",
    detail: { name: "run_kql_log_analytics", input: { query: inc.kql } },
  });
  steps.push({ kind: "thought", detail: inc.thought2 });
  steps.push({
    kind: "tool_use",
    detail: {
      name: "submit_verdict",
      input: {
        incidentId: inc.id,
        classification: inc.classification,
        confidence: inc.confidence,
      },
    },
  });
  return steps;
}

export const SANDBOX_INCIDENTS: SandboxIncident[] = [
  // =========================================================================
  // 1. BRUTE-FORCE LOGINS (5)
  // =========================================================================
  {
    id: "inc-001-password-spray-svc-backup",
    title: "Password spray from 45.95.169.184 against multiple accounts",
    severity: "High",
    source: "Sentinel",
    category: "brute_force",
    createdTimeUtc: "2026-05-11T03:47:09Z",
    description:
      "Sentinel rule 'Password spray detection' fired: 204 failed sign-ins from a single IP against 7 distinct UPNs within 28 minutes, followed by 1 successful login.",
    tactics: ["CredentialAccess", "InitialAccess"],
    techniques: ["T1110.003"],
    truthClassification: "TruePositive",
    truthRationale:
      "Known malicious ASN executed a spray, compromised no-MFA service account svc-backup@contoso.com, and downloaded 148 SharePoint files.",
    manualTriageBaselineMs: 1320_000,
    durationMs: 78_400,
    toolCalls: 12,
    entities: [
      { kind: "ip", value: "45.95.169.184" },
      { kind: "account", value: "svc-backup@contoso.com" },
      { kind: "account", value: "admin@contoso.com" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.97,
      summary:
        "IP 45.95.169.184 (AbuseIPDB score 96/100, Tor/VPS exit) executed 204 sign-in attempts across 7 accounts between 03:14–03:42 UTC. svc-backup@contoso.com authenticated successfully at 03:39:12 UTC with no MFA challenge enforced, then downloaded 148 files from Finance SharePoint within 4 minutes.",
      needsDeepDive: true,
      deepDivePlan: [
        "Enumerate all SharePoint and OneDrive FileDownloaded events for svc-backup@contoso.com over the past 14 days.",
        "Audit Conditional Access policy exclusions covering service accounts without MFA.",
        "Check Azure AD AuditLogs for app registrations, inbox rules, or role assignments created by svc-backup@contoso.com.",
      ],
      evidence: [
        {
          tool: "enrich_ip_reputation",
          query: "ip=45.95.169.184",
          observation: "AbuseIPDB confidence 96%, 412 reports, GreyNoise classification: malicious (scanner/spray).",
        },
        {
          tool: "run_kql_log_analytics",
          query: "SigninLogs | where IPAddress == '45.95.169.184' | summarize count() by ResultType, UserPrincipalName",
          observation: "204 failures (50126) across 7 UPNs; 1 success (ResultType 0) for svc-backup@contoso.com at 03:39:12 UTC.",
        },
        {
          tool: "get_user_risk_profile",
          query: "upn=svc-backup@contoso.com",
          observation: "MFA registered: false. Risk level: High. Excluded from CA-Require-MFA-AllUsers.",
        },
      ],
      recommendedActions: [
        { action: "disable_user", target: "svc-backup@contoso.com", rationale: "Compromised no-MFA service account with active exfiltration." },
        { action: "revoke_sessions", target: "svc-backup@contoso.com", rationale: "Invalidate active refresh tokens immediately." },
        { action: "block_indicator", target: "45.95.169.184", rationale: "Stop ongoing spray traffic at Conditional Access Named Locations." },
      ],
    },
    steps: makeSteps({
      id: "inc-001-password-spray-svc-backup",
      entities: [{ kind: "ip", value: "45.95.169.184" }, { kind: "account", value: "svc-backup@contoso.com" }],
      kql: "SigninLogs | where IPAddress == '45.95.169.184' | summarize count() by ResultType, UserPrincipalName",
      thought1: "High-severity password spray alert with 1 successful login. Pivoting to IP reputation and MFA state of targeted accounts.",
      thought2: "IP is known malicious (AbuseIPDB 96%). svc-backup succeeded without MFA and pulled 148 Finance docs. Clear TruePositive requiring deep dive.",
      classification: "TruePositive",
      confidence: 0.97,
    }),
  },
  {
    id: "inc-002-rdp-bruteforce-jump02",
    title: "RDP brute-force spike against VM-JUMP-02 from 193.142.146.35",
    severity: "High",
    source: "DefenderXDR",
    category: "brute_force",
    createdTimeUtc: "2026-05-11T07:19:44Z",
    description:
      "1,482 failed Windows Event ID 4625 logons (LogonType 10) within 15 minutes targeting local administrator on VM-JUMP-02.",
    tactics: ["CredentialAccess"],
    techniques: ["T1110.001"],
    truthClassification: "TruePositive",
    truthRationale:
      "External attacker actively brute-forcing exposed RDP port 3389 on VM-JUMP-02; 1 successful logon occurred as local account ops_temp.",
    manualTriageBaselineMs: 1140_000,
    durationMs: 64_200,
    toolCalls: 10,
    entities: [
      { kind: "host", value: "VM-JUMP-02" },
      { kind: "ip", value: "193.142.146.35" },
      { kind: "account", value: "ops_temp" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.94,
      summary:
        "193.142.146.35 attempted 1,482 RDP logons against VM-JUMP-02 between 07:02–07:17 UTC. One successful logon (Event 4624, LogonType 10) occurred for local account ops_temp at 07:16:03 UTC, followed by whoami and net user discovery commands.",
      needsDeepDive: true,
      deepDivePlan: [
        "Inspect NSG rules exposing TCP/3389 on VM-JUMP-02 to 0.0.0.0/0.",
        "Review DeviceProcessEvents on VM-JUMP-02 after 07:16:03 UTC for persistence or lateral movement.",
        "Rotate ops_temp credentials and audit other VMs sharing the same local password.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "SecurityEvent | where Computer == 'VM-JUMP-02' and EventID in (4624, 4625) | summarize count() by EventID, Account",
          observation: "1,482 failures (4625) and 1 success (4624) for ops_temp from 193.142.146.35.",
        },
        {
          tool: "enrich_ip_reputation",
          query: "ip=193.142.146.35",
          observation: "AbuseIPDB 89%, reported for RDP/SSH scanning across Europe.",
        },
      ],
      recommendedActions: [
        { action: "isolate_host", target: "VM-JUMP-02", rationale: "Confirmed external RDP compromise with post-login discovery." },
        { action: "block_indicator", target: "193.142.146.35", rationale: "Block offending IP at Azure Firewall." },
      ],
    },
    steps: makeSteps({
      id: "inc-002-rdp-bruteforce-jump02",
      entities: [{ kind: "ip", value: "193.142.146.35" }, { kind: "account", value: "ops_temp" }],
      kql: "SecurityEvent | where Computer == 'VM-JUMP-02' and EventID in (4624, 4625) | summarize count() by EventID, Account",
      thought1: "Checking whether any of the 1,482 RDP attempts succeeded and inspecting process telemetry on VM-JUMP-02.",
      thought2: "Confirmed Event 4624 for ops_temp followed by recon commands. Escalating as TruePositive.",
      classification: "TruePositive",
      confidence: 0.94,
    }),
  },
  {
    id: "inc-003-cred-stuffing-vpn-portal",
    title: "Distributed credential stuffing against Azure VPN gateway",
    severity: "Medium",
    source: "Sentinel",
    category: "brute_force",
    createdTimeUtc: "2026-05-11T10:05:12Z",
    description:
      "312 failed sign-ins across 44 employee accounts originating from 18 residential proxy IPs with randomized user agents.",
    tactics: ["CredentialAccess"],
    techniques: ["T1110.004"],
    truthClassification: "TruePositive",
    truthRationale:
      "Distributed credential stuffing campaign; MFA blocked 2 valid password hits (c.davis and m.patel), requiring password resets.",
    manualTriageBaselineMs: 1200_000,
    durationMs: 71_500,
    toolCalls: 11,
    entities: [
      { kind: "account", value: "c.davis@contoso.com" },
      { kind: "account", value: "m.patel@contoso.com" },
      { kind: "ip", value: "103.214.68.91" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.91,
      summary:
        "18 rotating proxy IPs executed 312 login attempts against 44 users. Two users (c.davis@contoso.com and m.patel@contoso.com) passed primary password verification (ResultType 50074 — Strong Auth Required) and were blocked only by MFA, indicating exposed passwords.",
      needsDeepDive: true,
      deepDivePlan: [
        "Check dark-web / breach exposure feeds for c.davis@contoso.com and m.patel@contoso.com.",
        "Force immediate password resets and confirm no legacy auth protocols bypassed MFA.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "SigninLogs | where AppDisplayName == 'Azure VPN' and ResultType in (50126, 50074)",
          observation: "310 bad password errors (50126) and 2 MFA-interrupted valid password hits (50074).",
        },
      ],
      recommendedActions: [
        { action: "revoke_sessions", target: "c.davis@contoso.com", rationale: "Password validated against attacker proxy." },
        { action: "request_user_confirmation", target: "m.patel@contoso.com", rationale: "Confirm user did not initiate VPN login." },
      ],
    },
    steps: makeSteps({
      id: "inc-003-cred-stuffing-vpn-portal",
      entities: [{ kind: "ip", value: "103.214.68.91" }, { kind: "account", value: "c.davis@contoso.com" }],
      kql: "SigninLogs | where AppDisplayName == 'Azure VPN' and ResultType in (50126, 50074)",
      thought1: "Distributed source IPs suggest credential stuffing rather than typo storm. Looking for ResultType 50074/50076.",
      thought2: "Two accounts matched valid passwords before MFA stopped the attacker. Confirmed TruePositive (compromised credentials).",
      classification: "TruePositive",
      confidence: 0.91,
    }),
  },
  {
    id: "inc-004-cicd-token-lockout-bp",
    title: "Repeated failed OAuth logins from GitHub Actions runner",
    severity: "Medium",
    source: "Sentinel",
    category: "brute_force",
    createdTimeUtc: "2026-05-12T01:14:22Z",
    description:
      "67 failed client-credential authentications for sp-terraform-deploy over 12 minutes from Azure Pipelines IP range.",
    tactics: ["CredentialAccess"],
    techniques: ["T1110"],
    truthClassification: "BenignPositive",
    truthRationale:
      "Rotated client secret was not yet updated in the staging deployment workflow, triggering repeated AADSTS7000215 errors.",
    manualTriageBaselineMs: 780_000,
    durationMs: 39_100,
    toolCalls: 7,
    entities: [
      { kind: "account", value: "sp-terraform-deploy" },
      { kind: "ip", value: "20.42.65.10" },
    ],
    verdict: {
      classification: "BenignPositive",
      confidence: 0.93,
      summary:
        "67 AADSTS7000215 (Invalid client secret) errors originated from verified Microsoft Azure DevOps egress IP 20.42.65.10 starting 8 minutes after a secret rotation audit event on sp-terraform-deploy. No unauthorized IPs or successful anomalous logins were observed.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "AuditLogs | where TargetResources has 'sp-terraform-deploy' | where OperationName has 'credentials'",
          observation: "Admin secret rotation logged at 01:06:11 UTC by platform-eng@contoso.com.",
        },
        {
          tool: "enrich_ip_reputation",
          query: "ip=20.42.65.10",
          observation: "ASN MSFT (Azure US East), GreyNoise: benign/unknown.",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "sp-terraform-deploy", rationale: "Expected failures following planned secret rotation." },
      ],
    },
    steps: makeSteps({
      id: "inc-004-cicd-token-lockout-bp",
      entities: [{ kind: "ip", value: "20.42.65.10" }, { kind: "account", value: "sp-terraform-deploy" }],
      kql: "AuditLogs | where TargetResources has 'sp-terraform-deploy'",
      thought1: "Checking if source IP belongs to Microsoft cloud infrastructure and whether credentials were recently rotated.",
      thought2: "Secret rotation occurred 8 minutes before the failures from an official Azure egress IP. Safe BenignPositive.",
      classification: "BenignPositive",
      confidence: 0.93,
    }),
  },
  {
    id: "inc-005-nat-gateway-retry-fp",
    title: "Spike in failed Exchange Online logins from HQ NAT IP",
    severity: "Low",
    source: "Sentinel",
    category: "brute_force",
    createdTimeUtc: "2026-05-12T13:28:04Z",
    description:
      "48 failed sign-ins from corporate egress 198.51.100.14 affecting 2 users after scheduled AD password expiry.",
    tactics: ["CredentialAccess"],
    techniques: ["T1110"],
    truthClassification: "FalsePositive",
    truthRationale:
      "Two employees had stale cached passwords in macOS Apple Mail after the 90-day corporate password reset window.",
    manualTriageBaselineMs: 660_000,
    durationMs: 31_800,
    toolCalls: 6,
    entities: [
      { kind: "ip", value: "198.51.100.14" },
      { kind: "account", value: "l.chen@contoso.com" },
    ],
    verdict: {
      classification: "FalsePositive",
      confidence: 0.96,
      summary:
        "All 48 failures originated from trusted HQ NAT gateway 198.51.100.14 with UserAgent 'MacOS Mail/16.0' immediately after both users completed scheduled 90-day password changes. Normal authenticated sessions followed within 15 minutes.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "SigninLogs | where IPAddress == '198.51.100.14' | summarize count() by UserAgent, ResultType",
          observation: "48 cached-credential retries (50126) from corporate NAT IP; zero external access.",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "l.chen@contoso.com", rationale: "Benign cached mail client password retry after expiry." },
      ],
    },
    steps: makeSteps({
      id: "inc-005-nat-gateway-retry-fp",
      entities: [{ kind: "ip", value: "198.51.100.14" }, { kind: "account", value: "l.chen@contoso.com" }],
      kql: "SigninLogs | where IPAddress == '198.51.100.14'",
      thought1: "Source IP matches registered HQ egress NAT. Checking password change audit logs.",
      thought2: "Both users changed passwords minutes prior; Apple Mail retried stale tokens. Clear FalsePositive.",
      classification: "FalsePositive",
      confidence: 0.96,
    }),
  },

  // =========================================================================
  // 2. IMPOSSIBLE TRAVEL (5)
  // =========================================================================
  {
    id: "inc-006-impossible-travel-token-replay",
    title: "Impossible travel: d.miller@contoso.com (London → Lagos in 11 min)",
    severity: "High",
    source: "Sentinel",
    category: "impossible_travel",
    createdTimeUtc: "2026-05-12T16:40:19Z",
    description:
      "User authenticated from London, UK at 16:28 UTC and accessed Exchange Web Services from Lagos, NG at 16:39 UTC (5,000+ km apart).",
    tactics: ["InitialAccess", "DefenseEvasion"],
    techniques: ["T1078.004", "T1528"],
    truthClassification: "TruePositive",
    truthRationale:
      "Stolen session cookie from prior phishing email replayed from an anonymous proxy IP in Lagos to create an inbox forwarding rule.",
    manualTriageBaselineMs: 1260_000,
    durationMs: 73_200,
    toolCalls: 11,
    entities: [
      { kind: "account", value: "d.miller@contoso.com" },
      { kind: "ip", value: "102.89.23.112" },
      { kind: "ip", value: "81.149.12.44" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.95,
      summary:
        "d.miller@contoso.com had a valid session on a managed Windows laptop in London (81.149.12.44), then the same SessionId appeared 11 minutes later from an unmanaged Linux browser in Lagos (102.89.23.112). Three minutes after arrival, an Outlook forwarding rule ('Move to RSS Feeds') targeting external Gmail was created.",
      needsDeepDive: true,
      deepDivePlan: [
        "Remove malicious mailbox forwarding rule and audit all sent emails in the last 24h.",
        "Trace original phishing message delivered to d.miller@contoso.com to identify other recipients.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "OfficeActivity | where UserId == 'd.miller@contoso.com' and Operation == 'New-InboxRule'",
          observation: "Inbox rule created from 102.89.23.112 at 16:42:08 UTC forwarding invoices to external address.",
        },
        {
          tool: "get_user_risk_profile",
          query: "upn=d.miller@contoso.com",
          observation: "Device compliance mismatch: compliant Windows → unmanaged Linux client with identical SessionId.",
        },
      ],
      recommendedActions: [
        { action: "revoke_sessions", target: "d.miller@contoso.com", rationale: "Active session token hijack confirmed." },
        { action: "escalate_to_analyst", target: "d.miller@contoso.com", rationale: "BEC risk: inspect mail exfiltration." },
      ],
    },
    steps: makeSteps({
      id: "inc-006-impossible-travel-token-replay",
      entities: [{ kind: "account", value: "d.miller@contoso.com" }, { kind: "ip", value: "102.89.23.112" }],
      kql: "OfficeActivity | where UserId == 'd.miller@contoso.com' and Operation == 'New-InboxRule'",
      thought1: "Comparing device fingerprints and SessionIds across the London and Lagos sign-ins.",
      thought2: "Identical SessionId replayed on unmanaged Linux host followed by suspicious New-InboxRule. Confirmed TruePositive.",
      classification: "TruePositive",
      confidence: 0.95,
    }),
  },
  {
    id: "inc-007-impossible-travel-exec-tokyo",
    title: "Impossible travel: vp.sales@contoso.com (New York → Tokyo in 19 min)",
    severity: "High",
    source: "Sentinel",
    category: "impossible_travel",
    createdTimeUtc: "2026-05-12T19:12:50Z",
    description:
      "Microsoft Entra ID Risk Event 'impossibleTravel' triggered for executive account vp.sales@contoso.com with simultaneous OAuth token refresh.",
    tactics: ["InitialAccess"],
    techniques: ["T1078"],
    truthClassification: "TruePositive",
    truthRationale:
      "Attacker using residential proxy in Tokyo accessed CRM export API while executive was physically in New York.",
    manualTriageBaselineMs: 1380_000,
    durationMs: 82_400,
    toolCalls: 13,
    entities: [
      { kind: "account", value: "vp.sales@contoso.com" },
      { kind: "ip", value: "126.182.91.14" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.92,
      summary:
        "Executive account vp.sales@contoso.com refreshed a Dynamics 365 OAuth token from Tokyo (126.182.91.14, residential proxy) 19 minutes after an interactive laptop sign-in from New York. The Tokyo IP executed 14 bulk CRM contact list queries before the alert fired.",
      needsDeepDive: true,
      deepDivePlan: [
        "Confirm executive physical location via corporate travel system.",
        "Review Dynamics 365 audit logs for exported customer PII.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "SigninLogs | where UserPrincipalName == 'vp.sales@contoso.com' | project TimeGenerated, Location, IPAddress, AppDisplayName",
          observation: "NYC corporate Wi-Fi at 18:53 UTC vs Tokyo proxy at 19:12 UTC accessing Dynamics 365 API.",
        },
      ],
      recommendedActions: [
        { action: "revoke_sessions", target: "vp.sales@contoso.com", rationale: "Halt unauthorized CRM data access." },
        { action: "request_user_confirmation", target: "vp.sales@contoso.com", rationale: "Verify travel status with executive assistant." },
      ],
    },
    steps: makeSteps({
      id: "inc-007-impossible-travel-exec-tokyo",
      entities: [{ kind: "account", value: "vp.sales@contoso.com" }, { kind: "ip", value: "126.182.91.14" }],
      kql: "SigninLogs | where UserPrincipalName == 'vp.sales@contoso.com'",
      thought1: "Executive account flagged for impossible travel. Checking OAuth app access from Tokyo IP.",
      thought2: "Bulk CRM queries from unmanaged Tokyo proxy while user active in NYC. High-confidence TruePositive.",
      classification: "TruePositive",
      confidence: 0.92,
    }),
  },
  {
    id: "inc-008-impossible-travel-aitm-missed",
    title: "Atypical travel: k.okafor@contoso.com (Chicago → Frankfurt in 24 min)",
    severity: "Medium",
    source: "Sentinel",
    category: "impossible_travel",
    createdTimeUtc: "2026-05-13T08:55:11Z",
    description:
      "Sign-in risk alert for k.okafor@contoso.com from Frankfurt datacenter IP shortly after Chicago session.",
    tactics: ["InitialAccess", "CredentialAccess"],
    techniques: ["T1078.004"],
    truthClassification: "TruePositive",
    truthRationale:
      "AiTM reverse-proxy kit hosted on Hetzner Frankfurt captured MFA session token; AI under-weighted the datacenter ASN because user historically used VPN.",
    manualTriageBaselineMs: 1140_000,
    durationMs: 58_700,
    toolCalls: 9,
    entities: [
      { kind: "account", value: "k.okafor@contoso.com" },
      { kind: "ip", value: "168.119.44.82" },
    ],
    verdict: {
      classification: "BenignPositive",
      confidence: 0.78,
      summary:
        "k.okafor@contoso.com previously connected through European VPN exits in March 2026. No immediate mail forwarding rules or mass file downloads were detected in the first 10 minutes; however, the Frankfurt IP belongs to a hosting provider (Hetzner) rather than the corporate VPN range, so analyst verification is recommended.",
      needsDeepDive: true,
      deepDivePlan: [
        "Verify whether 168.119.44.82 belongs to a personal VPN or an AiTM phishing proxy.",
        "Check Exchange mailbox access logs for MailItemsAccessed events.",
      ],
      evidence: [
        {
          tool: "enrich_ip_reputation",
          query: "ip=168.119.44.82",
          observation: "Hetzner Online GmbH (Germany). AbuseIPDB score 18% (low).",
        },
        {
          tool: "get_user_risk_profile",
          query: "upn=k.okafor@contoso.com",
          observation: "User has 3 historical EU VPN alerts closed as benign in past 60 days.",
        },
      ],
      recommendedActions: [
        { action: "request_user_confirmation", target: "k.okafor@contoso.com", rationale: "Confirm whether user enabled personal VPN in Frankfurt." },
      ],
    },
    steps: makeSteps({
      id: "inc-008-impossible-travel-aitm-missed",
      entities: [{ kind: "account", value: "k.okafor@contoso.com" }, { kind: "ip", value: "168.119.44.82" }],
      kql: "SigninLogs | where UserPrincipalName == 'k.okafor@contoso.com' and TimeGenerated > ago(30d)",
      thought1: "Checking historical VPN travel patterns for k.okafor and IP reputation of 168.119.44.82.",
      thought2: "Low AbuseIPDB score and prior EU VPN closures point toward BenignPositive, though hosting ASN warrants deep-dive review.",
      classification: "BenignPositive",
      confidence: 0.78,
    }),
  },
  {
    id: "inc-009-impossible-travel-corp-vpn-bp",
    title: "Impossible travel: s.williams@contoso.com (Dallas → Amsterdam in 4 min)",
    severity: "Low",
    source: "Sentinel",
    category: "impossible_travel",
    createdTimeUtc: "2026-05-13T11:22:09Z",
    description:
      "User signed in from Dallas ISP and 4 minutes later from Amsterdam corporate Zscaler node.",
    tactics: ["InitialAccess"],
    techniques: ["T1078"],
    truthClassification: "BenignPositive",
    truthRationale:
      "User connected to the company Zscaler EU failover gateway after Dallas node maintenance.",
    manualTriageBaselineMs: 600_000,
    durationMs: 28_400,
    toolCalls: 6,
    entities: [
      { kind: "account", value: "s.williams@contoso.com" },
      { kind: "ip", value: "165.225.202.18" },
    ],
    verdict: {
      classification: "BenignPositive",
      confidence: 0.96,
      summary:
        "Amsterdam IP 165.225.202.18 matches Contoso's registered Zscaler EU egress range and used the identical Intune-compliant device ID. No post-login anomalies occurred.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "enrich_ip_reputation",
          query: "ip=165.225.202.18",
          observation: "Registered corporate Zscaler proxy range (Named Location: Corp-Zscaler-EU).",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "s.williams@contoso.com", rationale: "Confirmed corporate VPN failover." },
      ],
    },
    steps: makeSteps({
      id: "inc-009-impossible-travel-corp-vpn-bp",
      entities: [{ kind: "account", value: "s.williams@contoso.com" }, { kind: "ip", value: "165.225.202.18" }],
      kql: "SigninLogs | where UserPrincipalName == 's.williams@contoso.com' | project DeviceDetail, IPAddress",
      thought1: "Validating whether 165.225.202.18 is in Named Locations.",
      thought2: "IP is Zscaler EU egress and DeviceId matches the compliant laptop. BenignPositive.",
      classification: "BenignPositive",
      confidence: 0.96,
    }),
  },
  {
    id: "inc-010-impossible-travel-roaming-fp",
    title: "Impossible travel: r.garcia@contoso.com (Toronto → Seattle in 8 min)",
    severity: "Low",
    source: "Sentinel",
    category: "impossible_travel",
    createdTimeUtc: "2026-05-13T14:09:31Z",
    description:
      "iOS Outlook mobile client reported Toronto then Seattle IP geolocation 8 minutes apart.",
    tactics: ["InitialAccess"],
    techniques: ["T1078"],
    truthClassification: "FalsePositive",
    truthRationale:
      "Apple iCloud Private Relay / mobile carrier IP geolocation drift on a managed iPhone.",
    manualTriageBaselineMs: 540_000,
    durationMs: 25_900,
    toolCalls: 5,
    entities: [
      { kind: "account", value: "r.garcia@contoso.com" },
      { kind: "ip", value: "172.225.192.41" },
    ],
    verdict: {
      classification: "FalsePositive",
      confidence: 0.97,
      summary:
        "Both sign-ins originated from the same MDM-managed iPhone (identical DeviceId and iOS Outlook token). 172.225.192.41 belongs to Apple iCloud Private Relay egress in North America.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "enrich_ip_reputation",
          query: "ip=172.225.192.41",
          observation: "Apple Inc. Private Relay ASN 714. Clean reputation.",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "r.garcia@contoso.com", rationale: "Expected iCloud Private Relay geolocation jump." },
      ],
    },
    steps: makeSteps({
      id: "inc-010-impossible-travel-roaming-fp",
      entities: [{ kind: "account", value: "r.garcia@contoso.com" }, { kind: "ip", value: "172.225.192.41" }],
      kql: "SigninLogs | where UserPrincipalName == 'r.garcia@contoso.com' | project DeviceDetail, UserAgent",
      thought1: "Checking device ownership and ASN for 172.225.192.41.",
      thought2: "Managed iPhone using Apple Private Relay. FalsePositive.",
      classification: "FalsePositive",
      confidence: 0.97,
    }),
  },

  // =========================================================================
  // 3. PRIVILEGE ESCALATION (5)
  // =========================================================================
  {
    id: "inc-011-privesc-global-admin-grant",
    title: "Unexpected Global Administrator role assignment outside PIM",
    severity: "High",
    source: "Sentinel",
    category: "privilege_escalation",
    createdTimeUtc: "2026-05-13T17:33:18Z",
    description:
      "Direct permanent Global Administrator assignment added to helpdesk.contractor@contoso.com bypassing Privileged Identity Management.",
    tactics: ["PrivilegeEscalation", "Persistence"],
    techniques: ["T1098.003"],
    truthClassification: "TruePositive",
    truthRationale:
      "Compromised service principal assigned Global Admin permanently to a contractor account.",
    manualTriageBaselineMs: 1440_000,
    durationMs: 88_100,
    toolCalls: 14,
    entities: [
      { kind: "account", value: "helpdesk.contractor@contoso.com" },
      { kind: "account", value: "sp-legacy-sync" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.98,
      summary:
        "Service principal sp-legacy-sync permanently assigned Global Administrator to helpdesk.contractor@contoso.com at 17:31:04 UTC without any PIM approval ticket. Within 2 minutes, the account created a new federated identity credential on an existing app registration.",
      needsDeepDive: true,
      deepDivePlan: [
        "Immediately remove Global Administrator role from helpdesk.contractor@contoso.com.",
        "Audit all role assignments and app credentials touched by sp-legacy-sync in the last 30 days.",
        "Rotate all secrets on sp-legacy-sync and downgrade its Microsoft Graph RoleManagement permissions.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "AuditLogs | where OperationName == 'Add member to role' | where TargetResources has 'Global Administrator'",
          observation: "Actor: sp-legacy-sync. Target: helpdesk.contractor@contoso.com. Bypassed PIM.",
        },
      ],
      recommendedActions: [
        { action: "disable_user", target: "helpdesk.contractor@contoso.com", rationale: "Unauthorized permanent Global Admin assignment." },
        { action: "escalate_to_analyst", target: "sp-legacy-sync", rationale: "High-impact identity persistence detected." },
      ],
    },
    steps: makeSteps({
      id: "inc-011-privesc-global-admin-grant",
      entities: [{ kind: "account", value: "helpdesk.contractor@contoso.com" }],
      kql: "AuditLogs | where OperationName == 'Add member to role'",
      thought1: "Permanent Global Admin assignment outside PIM is critical. Inspecting initiating actor and subsequent actions.",
      thought2: "sp-legacy-sync granted the role and a federated credential was added 2 minutes later. Urgent TruePositive.",
      classification: "TruePositive",
      confidence: 0.98,
    }),
  },
  {
    id: "inc-012-privesc-lsass-dump",
    title: "Credential dumping attempt (LSASS memory read) on WKSTN-FIN-19",
    severity: "High",
    source: "DefenderXDR",
    category: "privilege_escalation",
    createdTimeUtc: "2026-05-14T02:11:45Z",
    description:
      "Defender for Endpoint detected rundll32.exe invoking comsvcs.dll MiniDump against lsass.exe process ID 712.",
    tactics: ["CredentialAccess", "PrivilegeEscalation"],
    techniques: ["T1003.001"],
    truthClassification: "TruePositive",
    truthRationale:
      "Living-off-the-land LSASS dump executed via rundll32.exe comsvcs.dll after local privilege escalation.",
    manualTriageBaselineMs: 1380_000,
    durationMs: 79_600,
    toolCalls: 12,
    entities: [
      { kind: "host", value: "WKSTN-FIN-19" },
      { kind: "account", value: "t.nguyen@contoso.com" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.99,
      summary:
        "Process rundll32.exe C:\\Windows\\System32\\comsvcs.dll, MiniDump 712 C:\\ProgramData\\dbg.dmp full executed from an elevated PowerShell session on WKSTN-FIN-19. Defender partially blocked file exfiltration but the dump file remains referenced in command history.",
      needsDeepDive: true,
      deepDivePlan: [
        "Isolate WKSTN-FIN-19 and acquire volatile memory and C:\\ProgramData\\dbg.dmp.",
        "Reset KRBTGT (if DC reachability confirmed) and all cached domain admin credentials on WKSTN-FIN-19.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "DeviceProcessEvents | where DeviceName == 'WKSTN-FIN-19' and ProcessCommandLine has 'MiniDump'",
          observation: "Exact comsvcs.dll MiniDump targeting lsass.exe PID 712 at 02:10:52 UTC.",
        },
      ],
      recommendedActions: [
        { action: "isolate_host", target: "WKSTN-FIN-19", rationale: "Active LSASS credential dumping." },
        { action: "revoke_sessions", target: "t.nguyen@contoso.com", rationale: "Credentials potentially extracted from memory." },
      ],
    },
    steps: makeSteps({
      id: "inc-012-privesc-lsass-dump",
      entities: [{ kind: "account", value: "t.nguyen@contoso.com" }],
      kql: "DeviceProcessEvents | where DeviceName == 'WKSTN-FIN-19' and ProcessCommandLine has 'MiniDump'",
      thought1: "Examining DeviceProcessEvents for comsvcs.dll MiniDump parameters and parent process lineage.",
      thought2: "Unambiguous T1003.001 LSASS dump attempt. Critical TruePositive.",
      classification: "TruePositive",
      confidence: 0.99,
    }),
  },
  {
    id: "inc-013-privesc-oauth-consent-ambiguous",
    title: "High-privilege OAuth consent granted to 'DocuSync Helper'",
    severity: "Medium",
    source: "Sentinel",
    category: "privilege_escalation",
    createdTimeUtc: "2026-05-14T09:44:02Z",
    description:
      "User consented to multi-tenant OAuth application requesting Mail.ReadWrite and Files.ReadWrite.All.",
    tactics: ["PrivilegeEscalation", "Collection"],
    techniques: ["T1550.001"],
    truthClassification: "TruePositive",
    truthRationale:
      "Illicit consent grant phishing app exfiltrated legal contracts; AI lacked publisher verification metadata and marked Undetermined.",
    manualTriageBaselineMs: 1200_000,
    durationMs: 69_300,
    toolCalls: 10,
    entities: [
      { kind: "account", value: "j.brooks@contoso.com" },
    ],
    verdict: {
      classification: "Undetermined",
      confidence: 0.58,
      summary:
        "j.brooks@contoso.com granted Mail.ReadWrite and Files.ReadWrite.All to an unverified multi-tenant app named 'DocuSync Helper'. No procurement ticket was found, yet only 3 Graph API calls occurred so far. Manual review of publisher tenant ID and app redirect URI is required.",
      needsDeepDive: true,
      deepDivePlan: [
        "Verify publisher tenant ID and redirect URI domain registration date.",
        "Confirm with j.brooks@contoso.com and Legal Ops whether 'DocuSync Helper' is approved.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "AuditLogs | where OperationName == 'Consent to application' and TargetResources has 'DocuSync'",
          observation: "Delegated permissions Mail.ReadWrite + Files.ReadWrite.All granted at 09:42:17 UTC.",
        },
      ],
      recommendedActions: [
        { action: "request_user_confirmation", target: "j.brooks@contoso.com", rationale: "Confirm legitimacy of unverified OAuth app." },
        { action: "escalate_to_analyst", target: "j.brooks@contoso.com", rationale: "Requires publisher tenant attribution." },
      ],
    },
    steps: makeSteps({
      id: "inc-013-privesc-oauth-consent-ambiguous",
      entities: [{ kind: "account", value: "j.brooks@contoso.com" }],
      kql: "AuditLogs | where OperationName == 'Consent to application'",
      thought1: "Unverified OAuth app received broad Mail/Files write permissions. Checking API usage volume.",
      thought2: "Low API volume so far and missing vendor catalog match. Marking Undetermined for human review.",
      classification: "Undetermined",
      confidence: 0.58,
    }),
  },
  {
    id: "inc-014-privesc-kerberoasting-dc01",
    title: "Kerberoasting spike (RC4 TGS requests) targeting SQL service accounts",
    severity: "High",
    source: "DefenderXDR",
    category: "privilege_escalation",
    createdTimeUtc: "2026-05-14T12:18:55Z",
    description:
      "38 Kerberos TGS requests using RC4 encryption (0x17) sent by a single workstation account in 90 seconds.",
    tactics: ["CredentialAccess", "PrivilegeEscalation"],
    techniques: ["T1558.003"],
    truthClassification: "TruePositive",
    truthRationale:
      "Attacker executed Rubeus kerberoast against SPN accounts using weak RC4 downgrade.",
    manualTriageBaselineMs: 1320_000,
    durationMs: 74_800,
    toolCalls: 11,
    entities: [
      { kind: "host", value: "WKSTN-DEV-88" },
      { kind: "account", value: "svc-sql-prod" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.94,
      summary:
        "WKSTN-DEV-88 requested 38 Kerberos TGS tickets with RC4 encryption (TicketEncryptionType 0x17) in 90 seconds, far exceeding the baseline of 0–2/day for that host. Targets included svc-sql-prod and svc-bi-etl.",
      needsDeepDive: true,
      deepDivePlan: [
        "Isolate WKSTN-DEV-88 and inspect PowerShell script-block logs for Rubeus or Invoke-Kerberoast.",
        "Rotate passwords on all requested SPN accounts and enforce AES-256 Kerberos encryption.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "SecurityEvent | where EventID == 4769 and TicketEncryptionType == '0x17' | summarize count() by IpAddress, ServiceName",
          observation: "38 RC4 TGS requests from WKSTN-DEV-88 in 90 seconds.",
        },
      ],
      recommendedActions: [
        { action: "isolate_host", target: "WKSTN-DEV-88", rationale: "Active Kerberoasting enumeration." },
      ],
    },
    steps: makeSteps({
      id: "inc-014-privesc-kerberoasting-dc01",
      entities: [{ kind: "account", value: "svc-sql-prod" }],
      kql: "SecurityEvent | where EventID == 4769 and TicketEncryptionType == '0x17'",
      thought1: "Counting Event 4769 RC4 requests per host to separate legacy apps from active Kerberoasting.",
      thought2: "Burst of 38 unique SPN requests in 90s from a developer workstation confirms T1558.003.",
      classification: "TruePositive",
      confidence: 0.94,
    }),
  },
  {
    id: "inc-015-privesc-pim-change-window-bp",
    title: "Temporary Security Admin elevation via Entra PIM",
    severity: "Low",
    source: "Sentinel",
    category: "privilege_escalation",
    createdTimeUtc: "2026-05-14T22:02:10Z",
    description:
      "m.harris@contoso.com elevated to Security Administrator for 2 hours during approved maintenance window.",
    tactics: ["PrivilegeEscalation"],
    techniques: ["T1098"],
    truthClassification: "BenignPositive",
    truthRationale:
      "Standard PIM just-in-time elevation tied to approved change request CHG-4419.",
    manualTriageBaselineMs: 540_000,
    durationMs: 24_600,
    toolCalls: 5,
    entities: [
      { kind: "account", value: "m.harris@contoso.com" },
    ],
    verdict: {
      classification: "BenignPositive",
      confidence: 0.95,
      summary:
        "PIM activation by m.harris@contoso.com included MFA re-authentication, peer approval by soc-lead@contoso.com, and justification referencing CHG-4419 (2-hour TTL). Zero anomalous operations observed.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "AuditLogs | where OperationName has 'Add member to role completed (PIM activation)'",
          observation: "Approved by soc-lead@contoso.com with justification CHG-4419.",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "m.harris@contoso.com", rationale: "Approved PIM change window." },
      ],
    },
    steps: makeSteps({
      id: "inc-015-privesc-pim-change-window-bp",
      entities: [{ kind: "account", value: "m.harris@contoso.com" }],
      kql: "AuditLogs | where OperationName has 'PIM activation'",
      thought1: "Checking PIM justification and approver identity.",
      thought2: "Valid peer-approved CHG-4419 elevation with 2-hour expiry. BenignPositive.",
      classification: "BenignPositive",
      confidence: 0.95,
    }),
  },

  // =========================================================================
  // 4. PHISHING PAYLOADS & MALWARE (5)
  // =========================================================================
  {
    id: "inc-016-malware-wacatac-c2",
    title: "Malware detected on HOST-WIN-042 — Trojan:Win64/Wacatac.B!ml with C2",
    severity: "High",
    source: "DefenderXDR",
    category: "phishing_payload",
    createdTimeUtc: "2026-05-11T11:08:33Z",
    description:
      "Defender detected and partially remediated invoice.exe; child encoded PowerShell initiated outbound C2 connection before quarantine.",
    tactics: ["Execution", "CommandAndControl"],
    techniques: ["T1059.001", "T1071.001"],
    truthClassification: "TruePositive",
    truthRationale:
      "Malicious phishing payload executed encoded PowerShell and beaconed to known C2 IP 185.220.101.45.",
    manualTriageBaselineMs: 1500_000,
    durationMs: 91_200,
    toolCalls: 15,
    entities: [
      { kind: "host", value: "HOST-WIN-042" },
      { kind: "account", value: "bob@contoso.com" },
      { kind: "ip", value: "185.220.101.45" },
      { kind: "filehash", value: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678abcdef0123456789abcdef01" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.98,
      summary:
        "invoice.exe (Trojan:Win64/Wacatac.B!ml, 54/71 VT detections) spawned encoded PowerShell on HOST-WIN-042, which established an outbound TLS connection to known C2 185.220.101.45:443 at 11:02:24 UTC. Defender quarantined the dropper, but remediation is partial because the child process ran before block.",
      needsDeepDive: true,
      deepDivePlan: [
        "Isolate HOST-WIN-042 and collect live memory forensics.",
        "Run tenant-wide IOC sweep for SHA-256 a1b2c3...ef01 and C2 IP 185.220.101.45.",
        "Check bob@contoso.com mailbox for the delivery lure and purge across all mailboxes.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "DeviceNetworkEvents | where DeviceName == 'HOST-WIN-042' and RemoteIP == '185.220.101.45'",
          observation: "Outbound HTTPS connection from powershell.exe to 185.220.101.45:443 (24 KB transferred).",
        },
      ],
      recommendedActions: [
        { action: "isolate_host", target: "HOST-WIN-042", rationale: "Partial remediation with active C2 callout." },
        { action: "block_indicator", target: "185.220.101.45", rationale: "Block C2 egress tenant-wide." },
      ],
    },
    steps: makeSteps({
      id: "inc-016-malware-wacatac-c2",
      entities: [{ kind: "ip", value: "185.220.101.45" }, { kind: "account", value: "bob@contoso.com" }],
      kql: "DeviceNetworkEvents | where DeviceName == 'HOST-WIN-042' and RemoteIP == '185.220.101.45'",
      thought1: "Wacatac detection paired with encoded PowerShell. Checking whether outbound C2 succeeded before quarantine.",
      thought2: "24 KB transferred to known C2 185.220.101.45 after dropper execution. Critical TruePositive.",
      classification: "TruePositive",
      confidence: 0.98,
    }),
  },
  {
    id: "inc-017-phish-evilginx-aitm",
    title: "Suspicious AiTM phishing link clicked (login-micros0ft-auth.com)",
    severity: "High",
    source: "DefenderXDR",
    category: "phishing_payload",
    createdTimeUtc: "2026-05-15T06:21:14Z",
    description:
      "Defender for Office 365 URL click telemetry shows 2 users visited lookalike domain login-micros0ft-auth.com.",
    tactics: ["InitialAccess", "CredentialAccess"],
    techniques: ["T1566.002", "T1557"],
    truthClassification: "TruePositive",
    truthRationale:
      "Evilginx2 reverse-proxy phishing kit captured credentials and session cookies from 1 of 2 clicking users.",
    manualTriageBaselineMs: 1260_000,
    durationMs: 76_500,
    toolCalls: 12,
    entities: [
      { kind: "account", value: "e.martinez@contoso.com" },
      { kind: "account", value: "p.anderson@contoso.com" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.96,
      summary:
        "Two users clicked login-micros0ft-auth.com (domain registered 36 hours ago, flagged as Evilginx2 AiTM kit). e.martinez@contoso.com submitted credentials and triggered an immediate anomalous sign-in from Amsterdam 90 seconds later; p.anderson@contoso.com closed the tab.",
      needsDeepDive: true,
      deepDivePlan: [
        "Purge matching phishing emails from all tenant mailboxes.",
        "Block login-micros0ft-auth.com in Defender URL blocklist and proxy DNS.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "UrlClickEvents | where Url has 'login-micros0ft-auth.com' | project Timestamp, AccountUpn, ActionType",
          observation: "Clicks by e.martinez (06:18 UTC) and p.anderson (06:20 UTC).",
        },
      ],
      recommendedActions: [
        { action: "revoke_sessions", target: "e.martinez@contoso.com", rationale: "AiTM session capture confirmed." },
        { action: "block_indicator", target: "login-micros0ft-auth.com", rationale: "Active phishing domain." },
      ],
    },
    steps: makeSteps({
      id: "inc-017-phish-evilginx-aitm",
      entities: [{ kind: "account", value: "e.martinez@contoso.com" }],
      kql: "UrlClickEvents | where Url has 'login-micros0ft-auth.com'",
      thought1: "Typosquatting domain clicked by 2 employees. Correlating with SigninLogs for post-click token replay.",
      thought2: "e.martinez session replayed 90 seconds post-click. High-confidence TruePositive.",
      classification: "TruePositive",
      confidence: 0.96,
    }),
  },
  {
    id: "inc-018-phish-macro-xlsm",
    title: "Malicious Excel macro spawning wscript.exe on WKSTN-HR-07",
    severity: "High",
    source: "DefenderXDR",
    category: "phishing_payload",
    createdTimeUtc: "2026-05-15T10:12:41Z",
    description:
      "excel.exe opened Q2_Bonus_Schedule.xlsm from Outlook cache and launched wscript.exe executing %TEMP%\\update.vbs.",
    tactics: ["Execution"],
    techniques: ["T1566.001", "T1059.005"],
    truthClassification: "TruePositive",
    truthRationale:
      "Spear-phishing attachment attempted dropper execution via VBScript; Defender ASR rule blocked persistence.",
    manualTriageBaselineMs: 1140_000,
    durationMs: 65_100,
    toolCalls: 10,
    entities: [
      { kind: "host", value: "WKSTN-HR-07" },
      { kind: "account", value: "n.kim@contoso.com" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.95,
      summary:
        "Attachment Q2_Bonus_Schedule.xlsm (external sender hr-benefits-notice@gmail.com) invoked wscript.exe on WKSTN-HR-07. Attack Surface Reduction blocked outbound download of stage-2 payload, but host verification and mailbox purge are still required.",
      needsDeepDive: true,
      deepDivePlan: [
        "Verify no scheduled tasks or Run keys were written prior to ASR block.",
        "Hunt EmailEvents for other recipients of hr-benefits-notice@gmail.com.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "DeviceProcessEvents | where DeviceName == 'WKSTN-HR-07' and InitiatingProcessFileName == 'EXCEL.EXE'",
          observation: "excel.exe spawned wscript.exe //e:vbscript C:\\Users\\n.kim\\AppData\\Local\\Temp\\update.vbs.",
        },
      ],
      recommendedActions: [
        { action: "isolate_host", target: "WKSTN-HR-07", rationale: "Confirm no residual stage-2 payload." },
        { action: "block_indicator", target: "hr-benefits-notice@gmail.com", rationale: "Block external phishing sender." },
      ],
    },
    steps: makeSteps({
      id: "inc-018-phish-macro-xlsm",
      entities: [{ kind: "account", value: "n.kim@contoso.com" }],
      kql: "DeviceProcessEvents | where DeviceName == 'WKSTN-HR-07' and InitiatingProcessFileName == 'EXCEL.EXE'",
      thought1: "Excel spawning wscript.exe strongly indicates weaponized Office macro.",
      thought2: "External spoofed sender delivered Q2_Bonus_Schedule.xlsm; ASR blocked stage 2. TruePositive.",
      classification: "TruePositive",
      confidence: 0.95,
    }),
  },
  {
    id: "inc-019-phish-onenote-hta",
    title: "OneNote attachment launching mshta.exe blocked by EDR",
    severity: "Medium",
    source: "DefenderXDR",
    category: "phishing_payload",
    createdTimeUtc: "2026-05-15T14:50:28Z",
    description:
      "onenote.exe attempted to run embedded .hta script on WKSTN-MKT-11; blocked by SmartScreen/Defender.",
    tactics: ["Execution", "InitialAccess"],
    techniques: ["T1566.001", "T1218.005"],
    truthClassification: "TruePositive",
    truthRationale:
      "Classic OneNote phishing lure attempting HTA execution; blocked before network callback.",
    manualTriageBaselineMs: 960_000,
    durationMs: 51_400,
    toolCalls: 8,
    entities: [
      { kind: "host", value: "WKSTN-MKT-11" },
      { kind: "account", value: "a.foster@contoso.com" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.93,
      summary:
        "Embedded file 'View_Document.hta' inside a OneNote attachment triggered mshta.exe. Defender terminated mshta.exe within 120ms and zero outbound network connections were recorded. TruePositive phishing attempt (successfully contained).",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "DeviceProcessEvents | where DeviceName == 'WKSTN-MKT-11' and FileName == 'mshta.exe'",
          observation: "Process terminated by Defender before outbound socket creation.",
        },
      ],
      recommendedActions: [
        { action: "block_indicator", target: "View_Document.hta", rationale: "Prevent re-execution across tenant." },
      ],
    },
    steps: makeSteps({
      id: "inc-019-phish-onenote-hta",
      entities: [{ kind: "account", value: "a.foster@contoso.com" }],
      kql: "DeviceProcessEvents | where DeviceName == 'WKSTN-MKT-11' and FileName == 'mshta.exe'",
      thought1: "Checking if mshta.exe established any network connection before termination.",
      thought2: "Blocked in 120ms with zero egress. Confirmed TruePositive phishing payload (contained).",
      classification: "TruePositive",
      confidence: 0.93,
    }),
  },
  {
    id: "inc-020-phish-knowbe4-sim-bp",
    title: "Phishing link click detected (security-training.contoso-sim.net)",
    severity: "Low",
    source: "DefenderXDR",
    category: "phishing_payload",
    createdTimeUtc: "2026-05-15T16:10:03Z",
    description:
      "3 users clicked an email link matching Defender phishing simulation campaign header X-PHISH-SIM.",
    tactics: ["InitialAccess"],
    techniques: ["T1566.002"],
    truthClassification: "BenignPositive",
    truthRationale:
      "Authorized quarterly KnowBe4 security awareness phishing test.",
    manualTriageBaselineMs: 480_000,
    durationMs: 21_700,
    toolCalls: 4,
    entities: [
      { kind: "account", value: "j.lee@contoso.com" },
    ],
    verdict: {
      classification: "BenignPositive",
      confidence: 0.98,
      summary:
        "All 3 clicks originated from the authorized KnowBe4 Q2 security awareness campaign (verified sender IP and X-PHISH-SIM header). Zero malicious payloads or real credential theft occurred.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "EmailEvents | where RecipientEmailAddress == 'j.lee@contoso.com' | project SenderIPv4, Subject",
          observation: "Matches authorized KnowBe4 sending IP allowlist.",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "j.lee@contoso.com", rationale: "Authorized phishing awareness exercise." },
      ],
    },
    steps: makeSteps({
      id: "inc-020-phish-knowbe4-sim-bp",
      entities: [{ kind: "account", value: "j.lee@contoso.com" }],
      kql: "EmailEvents | where RecipientEmailAddress == 'j.lee@contoso.com'",
      thought1: "Checking sender IP against authorized simulation allowlist.",
      thought2: "Confirmed KnowBe4 Q2 exercise. BenignPositive.",
      classification: "BenignPositive",
      confidence: 0.98,
    }),
  },

  // =========================================================================
  // 5. BENIGN FALSE POSITIVES (5)
  // =========================================================================
  {
    id: "inc-021-failed-signins-sspr-fp",
    title: "Multiple failed sign-ins for user alice@contoso.com",
    severity: "Medium",
    source: "Sentinel",
    category: "benign_false_positive",
    createdTimeUtc: "2026-05-10T14:32:11Z",
    description:
      "8 BadPassword failures followed by a successful sign-in for alice@contoso.com from 73.45.118.22 within 12 minutes.",
    tactics: ["CredentialAccess"],
    techniques: ["T1110"],
    truthClassification: "FalsePositive",
    truthRationale:
      "User forgot password, completed MFA-verified Self-Service Password Reset (SSPR), and signed in normally.",
    manualTriageBaselineMs: 720_000,
    durationMs: 33_400,
    toolCalls: 6,
    entities: [
      { kind: "account", value: "alice@contoso.com" },
      { kind: "ip", value: "73.45.118.22" },
    ],
    verdict: {
      classification: "FalsePositive",
      confidence: 0.96,
      summary:
        "alice@contoso.com failed 8 sign-ins (BadPassword) from her normal Comcast residential IP 73.45.118.22, completed an MFA-verified Self-Service Password Reset at 14:29:14 UTC, and authenticated cleanly at 14:30:08 UTC.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "AuditLogs | where InitiatedBy has 'alice@contoso.com' and OperationName has 'Reset password'",
          observation: "Self-service password reset (success) logged between failures and successful login.",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "alice@contoso.com", rationale: "Normal user password reset." },
      ],
    },
    steps: makeSteps({
      id: "inc-021-failed-signins-sspr-fp",
      entities: [{ kind: "account", value: "alice@contoso.com" }, { kind: "ip", value: "73.45.118.22" }],
      kql: "AuditLogs | where InitiatedBy has 'alice@contoso.com'",
      thought1: "8 failed logins followed by success could be brute force or SSPR. Checking AuditLogs.",
      thought2: "Found MFA-verified SSPR row right before the successful login from home ISP. Clear FalsePositive.",
      classification: "FalsePositive",
      confidence: 0.96,
    }),
  },
  {
    id: "inc-022-fp-vuln-scanner",
    title: "Internal port scan detected from 10.10.5.12 (Nessus appliance)",
    severity: "Low",
    source: "Sentinel",
    category: "benign_false_positive",
    createdTimeUtc: "2026-05-16T03:00:15Z",
    description:
      "Internal host 10.10.5.12 probed 410 ports across subnet 10.10.20.0/24 during weekly scan window.",
    tactics: ["Discovery"],
    techniques: ["T1046"],
    truthClassification: "FalsePositive",
    truthRationale:
      "Scheduled weekly Nessus vulnerability scan from registered security appliance.",
    manualTriageBaselineMs: 540_000,
    durationMs: 26_100,
    toolCalls: 5,
    entities: [
      { kind: "ip", value: "10.10.5.12" },
    ],
    verdict: {
      classification: "BenignPositive",
      confidence: 0.86,
      summary:
        "10.10.5.12 is the registered Nessus vulnerability scanner running its scheduled Sunday 03:00 UTC sweep across production subnets. Expected internal telemetry; classified BenignPositive rather than FalsePositive to reflect genuine scanning activity.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "CMDB_Assets | where IPAddress == '10.10.5.12'",
          observation: "Asset role: SecOps Nessus Scanner (authorized).",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "10.10.5.12", rationale: "Authorized scheduled vulnerability scan." },
      ],
    },
    steps: makeSteps({
      id: "inc-022-fp-vuln-scanner",
      entities: [{ kind: "ip", value: "10.10.5.12" }],
      kql: "CMDB_Assets | where IPAddress == '10.10.5.12'",
      thought1: "Checking CMDB for internal scanner ownership.",
      thought2: "Authorized Nessus scanner on scheduled Sunday window. Safe to close.",
      classification: "BenignPositive",
      confidence: 0.86,
    }),
  },
  {
    id: "inc-023-fp-signed-powershell",
    title: "Encoded PowerShell flagged on WKSTN-IT-04",
    severity: "Low",
    source: "DefenderXDR",
    category: "benign_false_positive",
    createdTimeUtc: "2026-05-16T08:15:40Z",
    description:
      "Intune management agent launched powershell.exe -EncodedCommand to deploy Wi-Fi certificate profile.",
    tactics: ["Execution"],
    techniques: ["T1059.001"],
    truthClassification: "FalsePositive",
    truthRationale:
      "Standard IntuneWinAppUtil deployment script signed by Microsoft Corporation.",
    manualTriageBaselineMs: 600_000,
    durationMs: 29_500,
    toolCalls: 6,
    entities: [
      { kind: "host", value: "WKSTN-IT-04" },
      { kind: "account", value: "SYSTEM" },
    ],
    verdict: {
      classification: "FalsePositive",
      confidence: 0.97,
      summary:
        "Decoded PowerShell script installs the standard Contoso corporate Wi-Fi certificate profile and was launched by the Microsoft-signed IntuneManagementExtension.exe. No external network calls or suspicious child processes.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "DeviceProcessEvents | where DeviceName == 'WKSTN-IT-04' | project InitiatingProcessFileName, InitiatingProcessSignatureStatus",
          observation: "Parent: IntuneManagementExtension.exe (Signed / Microsoft Corporation).",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "WKSTN-IT-04", rationale: "Legitimate MDM configuration script." },
      ],
    },
    steps: makeSteps({
      id: "inc-023-fp-signed-powershell",
      entities: [{ kind: "account", value: "SYSTEM" }],
      kql: "DeviceProcessEvents | where DeviceName == 'WKSTN-IT-04'",
      thought1: "Decoding PowerShell command line and verifying parent process signature.",
      thought2: "Signed Microsoft IntuneManagementExtension deploying Wi-Fi cert. Clear FalsePositive.",
      classification: "FalsePositive",
      confidence: 0.97,
    }),
  },
  {
    id: "inc-024-fp-sharepoint-backup",
    title: "Bulk SharePoint download (620 files) by svc-veeam-m365",
    severity: "Medium",
    source: "Sentinel",
    category: "benign_false_positive",
    createdTimeUtc: "2026-05-16T04:12:00Z",
    description:
      "Unusually high SharePoint FileAccessed/FileDownloaded volume from svc-veeam-m365 within 20 minutes.",
    tactics: ["Exfiltration", "Collection"],
    techniques: ["T1530"],
    truthClassification: "FalsePositive",
    truthRationale:
      "New Veeam M365 nightly backup job onboarded yesterday; AI flagged it cautiously as TruePositive because baseline history was absent.",
    manualTriageBaselineMs: 900_000,
    durationMs: 49_800,
    toolCalls: 9,
    entities: [
      { kind: "account", value: "svc-veeam-m365" },
      { kind: "ip", value: "10.20.4.55" },
    ],
    verdict: {
      classification: "TruePositive",
      confidence: 0.62,
      summary:
        "svc-veeam-m365 downloaded 620 files across 4 SharePoint sites in 20 minutes, which is a 10x spike over the prior 30-day baseline (0 files). Internal IP 10.20.4.55 is unverified in the backup exclusion list, so caution is warranted until IT confirms ownership.",
      needsDeepDive: true,
      deepDivePlan: [
        "Confirm with Infrastructure Ops whether svc-veeam-m365 was newly onboarded to Veeam Backup for M365.",
        "Add 10.20.4.55 to the authorized backup watchlist if legitimate.",
      ],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "OfficeActivity | where UserId == 'svc-veeam-m365' | summarize count() by Operation",
          observation: "620 FileDownloaded events from 10.20.4.55 between 03:52–04:12 UTC.",
        },
      ],
      recommendedActions: [
        { action: "request_user_confirmation", target: "svc-veeam-m365", rationale: "Confirm backup job ownership." },
      ],
    },
    steps: makeSteps({
      id: "inc-024-fp-sharepoint-backup",
      entities: [{ kind: "ip", value: "10.20.4.55" }, { kind: "account", value: "svc-veeam-m365" }],
      kql: "OfficeActivity | where UserId == 'svc-veeam-m365'",
      thought1: "Large SharePoint download burst with zero historical baseline for svc-veeam-m365.",
      thought2: "Could be new backup job or unauthorized exfil. Erring cautious as TruePositive pending IT confirmation.",
      classification: "TruePositive",
      confidence: 0.62,
    }),
  },
  {
    id: "inc-025-fp-defender-packed-archive",
    title: "Suspicious archive extraction flagged on BUILD-RUNNER-03",
    severity: "Low",
    source: "DefenderXDR",
    category: "benign_false_positive",
    createdTimeUtc: "2026-05-16T11:30:22Z",
    description:
      "7z.exe extracted deeply nested archive containing unsigned test binaries during automated unit test run.",
    tactics: ["DefenseEvasion"],
    techniques: ["T1027"],
    truthClassification: "FalsePositive",
    truthRationale:
      "Automated CI build unpacking EICAR-free regression test fixtures inside ephemeral runner container.",
    manualTriageBaselineMs: 480_000,
    durationMs: 22_900,
    toolCalls: 5,
    entities: [
      { kind: "host", value: "BUILD-RUNNER-03" },
      { kind: "account", value: "ci-runner" },
    ],
    verdict: {
      classification: "FalsePositive",
      confidence: 0.94,
      summary:
        "7z.exe unpacked regression test artifacts inside /workspace/tests/fixtures on ephemeral CI host BUILD-RUNNER-03. Zero malicious hashes matched VirusTotal and no outbound connections occurred during the job.",
      needsDeepDive: false,
      deepDivePlan: [],
      evidence: [
        {
          tool: "run_kql_log_analytics",
          query: "DeviceFileEvents | where DeviceName == 'BUILD-RUNNER-03' and FolderPath has 'fixtures'",
          observation: "CI test fixture extraction matching nightly pipeline schedule.",
        },
      ],
      recommendedActions: [
        { action: "close_incident", target: "BUILD-RUNNER-03", rationale: "Expected CI build test fixture extraction." },
      ],
    },
    steps: makeSteps({
      id: "inc-025-fp-defender-packed-archive",
      entities: [{ kind: "account", value: "ci-runner" }],
      kql: "DeviceFileEvents | where DeviceName == 'BUILD-RUNNER-03'",
      thought1: "Checking file paths and hashes on ephemeral CI build host.",
      thought2: "Clean test fixtures unpacked on schedule with zero network egress. FalsePositive.",
      classification: "FalsePositive",
      confidence: 0.94,
    }),
  },
];

export function getSandboxIncidentById(id: string): SandboxIncident | undefined {
  return SANDBOX_INCIDENTS.find((i) => i.id === id);
}
