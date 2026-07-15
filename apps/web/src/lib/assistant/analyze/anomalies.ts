import type { AssistantFact } from "../tools/envelope";
import type { EvidencePackage } from "./evidence-package";
import { buildAdminHref, type AssistantAction } from "./deep-links";
import type { AssistantFilterInput } from "../tools/resolve-filters";

/**
 * Code-only anomaly detection over tool evidence.
 *
 * Rules are deterministic thresholds / presence checks. They never invent
 * numbers — they only reference facts that already exist in the evidence
 * package. Reproducible without Ollama.
 */

export type AnomalySeverity = "critical" | "warning" | "info";

export type AssistantAnomaly = {
  id: string;
  severity: AnomalySeverity;
  title: string;
  detail: string;
  /** Fact keys (or suffixes) that justified this finding. */
  relatedFactKeys: string[];
  href?: string;
};

function factNumber(facts: AssistantFact[], keyOrSuffix: string): number | null {
  const match = facts.find(
    (f) => f.key === keyOrSuffix || f.key.endsWith(`.${keyOrSuffix}`) || f.key.endsWith(keyOrSuffix)
  );
  if (!match) return null;
  if (typeof match.value === "number" && Number.isFinite(match.value)) return match.value;
  if (typeof match.value === "string" && match.value.trim() !== "" && !Number.isNaN(Number(match.value))) {
    return Number(match.value);
  }
  return null;
}

function factAny(facts: AssistantFact[], predicates: Array<(f: AssistantFact) => boolean>): AssistantFact | null {
  return facts.find((f) => predicates.some((p) => p(f))) ?? null;
}

/**
 * Detect attention signals from the current evidence package.
 * Conservative: empty queues are info (not critical); absent counts warn.
 */
export function detectAnomalies(
  evidence: EvidencePackage,
  filters?: AssistantFilterInput
): AssistantAnomaly[] {
  const facts = evidence.facts;
  const anomalies: AssistantAnomaly[] = [];

  const push = (anomaly: AssistantAnomaly) => {
    if (!anomalies.some((a) => a.id === anomaly.id)) anomalies.push(anomaly);
  };

  const needCorrection = factNumber(facts, "needCorrection");
  if (needCorrection != null && needCorrection > 0) {
    push({
      id: "queue.need_correction",
      severity: needCorrection >= 10 ? "warning" : "info",
      title: "Files need correction",
      detail: `${needCorrection} file(s) currently need correction in the selected window.`,
      relatedFactKeys: ["needCorrection"],
      href: buildAdminHref("issues", filters),
    });
  }

  const wrongFolder = factNumber(facts, "wrongFolder");
  if (wrongFolder != null && wrongFolder > 0) {
    push({
      id: "issues.wrong_folder",
      severity: "warning",
      title: "Wrong-folder events",
      detail: `${wrongFolder} wrong-folder event(s) in the selected window.`,
      relatedFactKeys: ["wrongFolder"],
      href: buildAdminHref("issues", filters),
    });
  }

  const unreviewed = factNumber(facts, "unreviewedReverts");
  if (unreviewed != null && unreviewed > 0) {
    push({
      id: "issues.unreviewed_reverts",
      severity: "warning",
      title: "Unreviewed reverts",
      detail: `${unreviewed} unreviewed revert(s) waiting for review.`,
      relatedFactKeys: ["unreviewedReverts"],
      href: buildAdminHref("issues", filters),
    });
  }

  const openFlags = factNumber(facts, "openFlags");
  if (openFlags != null && openFlags > 0) {
    push({
      id: "issues.open_flags",
      severity: openFlags >= 5 ? "warning" : "info",
      title: "Open flags",
      detail: `${openFlags} open flag(s) in the issues report.`,
      relatedFactKeys: ["openFlags"],
      href: buildAdminHref("issues", filters),
    });
  }

  const offline = factNumber(facts, "offline");
  if (offline != null && offline > 0) {
    push({
      id: "agent.offline",
      severity: "critical",
      title: "Offline watch agent(s)",
      detail: `${offline} agent(s) are offline (live heartbeat snapshot).`,
      relatedFactKeys: ["offline"],
      href: buildAdminHref("overview", filters),
    });
  }

  const degraded = factNumber(facts, "degraded");
  if (degraded != null && degraded > 0) {
    push({
      id: "agent.degraded",
      severity: "warning",
      title: "Degraded watch agent(s)",
      detail: `${degraded} agent(s) are degraded (live heartbeat snapshot).`,
      relatedFactKeys: ["degraded"],
      href: buildAdminHref("overview", filters),
    });
  }

  const activeOt = factNumber(facts, "active") ?? factNumber(facts, "activeOvertimeSessions");
  // Prefer overtime-specific active when both exist — "active" alone is ambiguous
  // across tools; only flag when an overtime tool fact is present.
  const otActiveFact = factAny(facts, [
    (f) => f.key === "active" && f.source.includes("overtime"),
    (f) => f.key === "activeOvertimeSessions",
  ]);
  if (otActiveFact && typeof otActiveFact.value === "number" && otActiveFact.value > 0) {
    push({
      id: "overtime.active",
      severity: "info",
      title: "Active overtime sessions",
      detail: `${otActiveFact.value} active overtime session(s).`,
      relatedFactKeys: [otActiveFact.key],
      href: buildAdminHref("overtime", filters),
    });
  } else if (activeOt != null && activeOt > 0 && facts.some((f) => f.key === "activeOvertimeSessions")) {
    push({
      id: "overtime.active",
      severity: "info",
      title: "Active overtime sessions",
      detail: `${activeOt} active overtime session(s).`,
      relatedFactKeys: ["activeOvertimeSessions"],
      href: buildAdminHref("overtime", filters),
    });
  }

  const absent = factNumber(facts, "absent");
  if (absent != null && absent > 0) {
    push({
      id: "roster.absent",
      severity: "warning",
      title: "Roster absences",
      detail: `${absent} scheduled person(s) had no tracked activity in the window.`,
      relatedFactKeys: ["absent"],
      href: buildAdminHref("roster", filters),
    });
  }

  const unexpected = factNumber(facts, "unexpected");
  if (unexpected != null && unexpected > 0) {
    push({
      id: "roster.unexpected",
      severity: "info",
      title: "Unexpected activity",
      detail: `${unexpected} person(s) had activity without being on the roster for this shift.`,
      relatedFactKeys: ["unexpected"],
      href: buildAdminHref("roster", filters),
    });
  }

  const pendingArrange = factNumber(facts, "pendingArrangeFiles");
  if (pendingArrange != null && pendingArrange > 0) {
    push({
      id: "qc2.pending_arrange",
      severity: pendingArrange >= 20 ? "warning" : "info",
      title: "QC2 pending arrange",
      detail: `${pendingArrange} file(s) pending QC2 Arrange (live QC2 portfolio).`,
      relatedFactKeys: ["pendingArrangeFiles"],
      href: buildAdminHref("qc2", filters),
    });
  }

  const targetPct = factNumber(facts, "targetAchievementPercent");
  const targetEligible = factNumber(facts, "targetEligible");
  if (
    targetPct != null &&
    targetEligible != null &&
    targetEligible > 0 &&
    targetPct < 50
  ) {
    push({
      id: "performance.target_low",
      severity: "warning",
      title: "Low target achievement",
      detail: `Target achievement is ${targetPct}% across ${targetEligible} eligible file(s) (elapsed vs production target — not productive-time efficiency).`,
      relatedFactKeys: ["targetAchievementPercent", "targetEligible"],
      href: buildAdminHref("performance", filters),
    });
  }

  const deliveryBacklog = factNumber(facts, "deliveryBacklog");
  if (deliveryBacklog != null && deliveryBacklog > 0) {
    push({
      id: "delivery.backlog",
      severity: deliveryBacklog >= 10 ? "warning" : "info",
      title: "Delivery backlog",
      detail: `${deliveryBacklog} order(s) in delivery backlog (awaiting arrange / Complete QC2).`,
      relatedFactKeys: ["deliveryBacklog"],
      href: buildAdminHref("qc2", filters),
    });
  }

  // Empty-queue info only when we explicitly measured a zero for a queue metric.
  if (needCorrection === 0) {
    push({
      id: "queue.need_correction_empty",
      severity: "info",
      title: "Need-correction queue empty",
      detail: "Need correction is 0 for the selected window (valid empty queue).",
      relatedFactKeys: ["needCorrection"],
    });
  }

  return anomalies.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
}

function severityRank(severity: AnomalySeverity): number {
  if (severity === "critical") return 0;
  if (severity === "warning") return 1;
  return 2;
}

export function anomaliesToActions(anomalies: AssistantAnomaly[]): AssistantAction[] {
  const out: AssistantAction[] = [];
  for (const anomaly of anomalies) {
    if (!anomaly.href) continue;
    if (out.some((a) => a.href === anomaly.href)) continue;
    out.push({ label: anomaly.title, href: anomaly.href });
  }
  return out.slice(0, 6);
}

/** Deterministic analyze summary from anomalies + top facts — no LLM required. */
export function buildAnalyzeSummary(
  evidence: EvidencePackage,
  anomalies: AssistantAnomaly[]
): string {
  const filterBits = [
    evidence.filters.workDate ? `workDate ${evidence.filters.workDate}` : null,
    evidence.filters.shiftId ? `shift ${evidence.filters.shiftId}` : null,
  ].filter(Boolean);
  const filterLine = filterBits.length ? ` (${filterBits.join(", ")})` : "";

  const actionable = anomalies.filter((a) => a.severity !== "info" || a.id !== "queue.need_correction_empty");
  if (actionable.length === 0) {
    return `Analyze${filterLine}: no attention signals from the current tool evidence. Review exact figures below.`;
  }

  const critical = actionable.filter((a) => a.severity === "critical").length;
  const warning = actionable.filter((a) => a.severity === "warning").length;
  const heads = actionable
    .slice(0, 4)
    .map((a) => a.title)
    .join("; ");

  return `Analyze${filterLine}: ${critical} critical, ${warning} warning signal(s). ${heads}.`;
}
