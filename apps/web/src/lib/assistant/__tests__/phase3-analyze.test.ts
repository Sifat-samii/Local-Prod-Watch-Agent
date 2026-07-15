import { describe, expect, it } from "vitest";
import { detectAnomalies, buildAnalyzeSummary } from "@/lib/assistant/analyze/anomalies";
import { buildEvidencePackage } from "@/lib/assistant/analyze/evidence-package";
import { fact, makeToolResult } from "@/lib/assistant/tools/envelope";
import { caveatsForMetricIds } from "@/lib/assistant/analyze/contract-caveats";
import { buildAdminHref, actionsForTools } from "@/lib/assistant/analyze/deep-links";
import {
  looksLikeAnalyzeQuestion,
  routeAssistantQuestion,
  selectAnalyzeToolCalls,
} from "@/lib/assistant/routing/intent";

function packageFromFacts(
  facts: ReturnType<typeof fact>[],
  tool = "get_admin_overview",
  metricIds: string[] = []
) {
  return buildEvidencePackage([
    makeToolResult({
      tool,
      status: "ok",
      filters: { workDate: "2026-07-15", shiftId: "morning", isLive: true },
      metricIds,
      limitations: [],
      facts,
      data: {},
    }),
  ]);
}

describe("analyze routing", () => {
  it("detects analyze questions", () => {
    expect(looksLikeAnalyzeQuestion("Analyze this shift — what needs attention?")).toBe(true);
    expect(looksLikeAnalyzeQuestion("What's wrong right now?")).toBe(true);
    expect(routeAssistantQuestion("Where should I focus this shift?")).toBe("analyze");
  });

  it("builds an analyze tool packet with overview + issues + agent", () => {
    const calls = selectAnalyzeToolCalls("Analyze overtime risks");
    expect(calls.map((c) => c.tool)).toEqual(
      expect.arrayContaining(["get_admin_overview", "get_issue_summary", "get_agent_health"])
    );
    expect(calls.some((c) => c.tool === "get_overtime_summary")).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(4);
  });
});

describe("code-only anomalies", () => {
  it("flags need correction, offline agents, and wrong folder from facts only", () => {
    const overview = makeToolResult({
      tool: "get_admin_overview",
      status: "ok",
      filters: { workDate: "2026-07-15", shiftId: "morning" },
      metricIds: ["need_correction"],
      limitations: [],
      facts: [
        fact("needCorrection", "Need correction", 12, "need_correction", "files"),
        fact("wrongFolder", "Wrong folder", 3, "issues.wrongFolder", "events"),
      ],
      data: {},
    });
    const agents = makeToolResult({
      tool: "get_agent_health",
      status: "ok",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [
        fact("offline", "Offline", 1, "listAgentStatuses.health", "agents"),
        fact("degraded", "Degraded", 0, "listAgentStatuses.health", "agents"),
      ],
      data: {},
    });
    const evidence = buildEvidencePackage([overview, agents]);
    const anomalies = detectAnomalies(evidence, {
      workDate: "2026-07-15",
      shiftId: "morning",
    });

    expect(anomalies.some((a) => a.id === "queue.need_correction")).toBe(true);
    expect(anomalies.some((a) => a.id === "issues.wrong_folder")).toBe(true);
    expect(anomalies.some((a) => a.id === "agent.offline" && a.severity === "critical")).toBe(true);

    const offline = anomalies.find((a) => a.id === "agent.offline");
    expect(offline?.detail).toContain("1");
    expect(offline?.href).toContain("/admin/overview");
    expect(offline?.href).toContain("workDate=2026-07-15");
  });

  it("does not invent anomalies when queues are healthy", () => {
    const evidence = packageFromFacts([
      fact("needCorrection", "Need correction", 0, "need_correction", "files"),
      fact("wrongFolder", "Wrong folder", 0, "issues.wrongFolder", "events"),
    ]);
    const anomalies = detectAnomalies(evidence);
    expect(anomalies.some((a) => a.severity === "critical")).toBe(false);
    expect(anomalies.some((a) => a.id === "queue.need_correction_empty")).toBe(true);
  });

  it("flags low target achievement only with eligible sample", () => {
    const evidence = packageFromFacts([
      fact("targetAchievementPercent", "Target achievement", 40, "target_achievement", "%"),
      fact("targetEligible", "Target eligible sample", 20, "target_achievement", "files"),
    ]);
    const anomalies = detectAnomalies(evidence);
    expect(anomalies.some((a) => a.id === "performance.target_low")).toBe(true);

    const noSample = packageFromFacts([
      fact("targetAchievementPercent", "Target achievement", 40, "target_achievement", "%"),
      fact("targetEligible", "Target eligible sample", 0, "target_achievement", "files"),
    ]);
    expect(detectAnomalies(noSample).some((a) => a.id === "performance.target_low")).toBe(false);
  });

  it("builds a deterministic analyze summary without Ollama", () => {
    const evidence = packageFromFacts([
      fact("needCorrection", "Need correction", 5, "need_correction", "files"),
    ]);
    const anomalies = detectAnomalies(evidence);
    const summary = buildAnalyzeSummary(evidence, anomalies);
    expect(summary.toLowerCase()).toContain("analyze");
    expect(summary).toMatch(/warning|signal/i);
  });
});

describe("contract caveats + deep links", () => {
  it("surfaces caveats from supported metric contracts", () => {
    const caveats = caveatsForMetricIds(["need_correction", "target_achievement"]);
    expect(caveats.length).toBeGreaterThan(0);
    expect(caveats.join(" ")).toMatch(/Need Correction|Target achievement/i);
  });

  it("builds filter-preserving admin hrefs and actions", () => {
    const href = buildAdminHref("issues", { workDate: "2026-07-15", shiftId: "evening" });
    expect(href).toBe("/admin/issues?workDate=2026-07-15&shiftId=evening");
    const actions = actionsForTools(["get_qc2_summary", "get_overtime_summary"], {
      workDate: "2026-07-15",
      shiftId: "morning",
    });
    expect(actions.some((a) => a.href.includes("/admin/qc2"))).toBe(true);
    expect(actions.some((a) => a.href.includes("/admin/overtime"))).toBe(true);
  });
});
