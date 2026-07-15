import { describe, expect, it } from "vitest";
import {
  detectUnsupportedMetricRequest,
  unsupportedMetricMessage,
} from "@/lib/assistant/tools/metric-availability";
import { selectToolCalls, routeAssistantQuestion } from "@/lib/assistant/routing/intent";
import {
  buildAllowedNumberSet,
  checkNumericFaithfulness,
  extractNumbers,
  normalizeNumber,
} from "@/lib/assistant/analyze/faithfulness-numeric";
import { buildDeterministicSummary, buildEvidencePackage } from "@/lib/assistant/analyze/evidence-package";
import { fact, makeToolResult } from "@/lib/assistant/tools/envelope";
import type { CandidateAnswer } from "@/lib/assistant/schema";
import { getMetricDefinitionTool } from "@/lib/assistant/tools/get-metric-definition";

describe("metric availability gate", () => {
  it("detects unavailable metrics and refuses estimation language", () => {
    const contract = detectUnsupportedMetricRequest("What is our first-pass approval rate?");
    expect(contract?.id).toBe("first_pass_approval");
    expect(contract?.availability).toBe("unavailable");
    expect(unsupportedMetricMessage(contract!)).toMatch(/not a supported/i);
  });

  it("does not flag supported live questions", () => {
    expect(detectUnsupportedMetricRequest("How many files need correction?")).toBeNull();
  });
});

describe("metric definition tool", () => {
  it("returns unavailable availability without inventing a value", () => {
    const result = getMetricDefinitionTool({ metricId: "first_pass_approval" });
    expect(result.status).toBe("ok");
    expect(result.facts.some((f) => f.key === "availability" && f.value === "unavailable")).toBe(true);
  });
});

describe("intent tool selection", () => {
  it("routes live count questions to tools", () => {
    expect(routeAssistantQuestion("How many files need correction this shift?")).toBe("tools");
    const calls = selectToolCalls("How many files need correction this shift?");
    expect(calls.some((c) => c.tool === "get_admin_overview")).toBe(true);
  });

  it("routes folder meaning questions to docs", () => {
    expect(routeAssistantQuestion("What does the _QC_Done folder mean?")).toBe("docs");
  });

  it("selects agent health for heartbeat questions", () => {
    const calls = selectToolCalls("How many agents are healthy right now?");
    expect(calls.some((c) => c.tool === "get_agent_health")).toBe(true);
  });
});

describe("numeric faithfulness", () => {
  it("normalizes and extracts numbers", () => {
    expect(normalizeNumber("012")).toBe("12");
    expect(extractNumbers("Need correction: 7 files, avg 12.5 minutes")).toEqual(["7", "12.5"]);
  });

  it("allows narrative numbers present in facts", () => {
    const facts = [fact("needCorrection", "Need correction", 7, "need_correction", "files")];
    const answer: CandidateAnswer = {
      summary: "There are 7 files that need correction.",
      sections: [],
      citations: [],
      caveats: [],
      confidence: "high",
    };
    expect(checkNumericFaithfulness(answer, facts).ok).toBe(true);
  });

  it("hard-fails invented narrative numbers", () => {
    const facts = [fact("needCorrection", "Need correction", 7, "need_correction", "files")];
    const answer: CandidateAnswer = {
      summary: "There are 9 files that need correction.",
      sections: [],
      citations: [],
      caveats: [],
      confidence: "high",
    };
    const result = checkNumericFaithfulness(answer, facts);
    expect(result.ok).toBe(false);
    expect(result.violations.join(" ")).toContain("9");
  });

  it("builds allowed set from facts", () => {
    const allowed = buildAllowedNumberSet([
      fact("a", "A", 3, "a"),
      fact("b", "B", 12.5, "b"),
    ]);
    expect(allowed.has("3")).toBe(true);
    expect(allowed.has("12.5")).toBe(true);
  });
});

describe("evidence package", () => {
  it("carries tool facts into deterministic summary", () => {
    const package_ = buildEvidencePackage([
      makeToolResult({
        tool: "get_admin_overview",
        status: "ok",
        filters: { workDate: "2026-07-14", shiftId: "morning", isLive: true },
        metricIds: ["need_correction"],
        limitations: ["snapshot"],
        facts: [fact("needCorrection", "Need correction", 4, "need_correction", "files")],
        data: { kpis: { needCorrection: 4 } },
      }),
    ]);
    expect(package_.facts).toHaveLength(1);
    const summary = buildDeterministicSummary(package_);
    expect(summary).toContain("4");
    expect(summary).toContain("Need correction");
  });
});
