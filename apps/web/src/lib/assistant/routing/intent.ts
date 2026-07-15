import type { ToolCallRequest, AssistantToolName } from "../tools/registry";

/**
 * Intent routing.
 *
 * Docs vs live tools vs analyze is decided heuristically (no LLM classifier).
 */

const LIVE_DATA_HINTS = [
  /\bhow many\b/i,
  /\bcount\b/i,
  /\btoday\b/i,
  /\bright now\b/i,
  /\bcurrent(ly)?\b/i,
  /\bthis (shift|week)\b/i,
  /\bnumber of\b/i,
  /\bhow much\b/i,
  /\bkpi\b/i,
  /\boverview\b/i,
  /\bdashboard\b/i,
  /\bperformance\b/i,
  /\bthroughput\b/i,
  /\bovertime\b|\b\bot\b/i,
  /\broster\b/i,
  /\bagent\b/i,
  /\bneed correction\b/i,
  /\bneed qc\b/i,
  /\bqc2\b/i,
  /\bready to upload\b/i,
];

const DOCS_HINTS = [
  /\bhow does\b/i,
  /\bwhat (is|are|does|do)\b.*\b(mean|folder|status|workflow|rule)/i,
  /\bexplain\b/i,
  /\bdefinition of\b/i,
  /\bwhat does\b.+\bfolder\b/i,
  /\bdocument/i,
];

const ANALYZE_HINTS = [
  /\banaly[sz]e\b/i,
  /\bwhat('?s| is) (wrong|going on|off|broken|at risk)\b/i,
  /\battention\b/i,
  /\banomal/i,
  /\bwhere should i (look|focus|start)\b/i,
  /\bwhat needs (attention|review)\b/i,
  /\bhealth check\b/i,
  /\bspot (?:any )?issues\b/i,
  /\brisks?\b/i,
  /\bflags? (to review|open)\b/i,
];

export type AssistantRouteKind = "docs" | "tools" | "analyze";

export function looksLikeLiveDataQuestion(message: string): boolean {
  return LIVE_DATA_HINTS.some((pattern) => pattern.test(message));
}

export function looksLikeDocsQuestion(message: string): boolean {
  return DOCS_HINTS.some((pattern) => pattern.test(message));
}

export function looksLikeAnalyzeQuestion(message: string): boolean {
  return ANALYZE_HINTS.some((pattern) => pattern.test(message));
}

/**
 * Pick tools from free text. Conservative: prefer overview + the most specific
 * matching domain tool. Never invent IDs the user did not provide.
 */
export function selectToolCalls(message: string): ToolCallRequest[] {
  const lower = message.toLowerCase();
  const calls: ToolCallRequest[] = [];

  const push = (tool: AssistantToolName, args?: ToolCallRequest["args"]) => {
    if (!calls.some((c) => c.tool === tool)) calls.push({ tool, args });
  };

  if (/\bmetric (definition|mean|means|contract)\b|\bwhat is .+ (metric|kpi)\b/i.test(lower)) {
    push("get_metric_definition", { query: message });
  }

  if (/\bagents?\b|\bwatch[- ]?agent\b|\bheartbeat\b/i.test(lower)) {
    push("get_agent_health");
  }

  if (/\bqc2\b|\bfinal delivery\b|\barrange\b|\bready to upload\b/i.test(lower)) {
    push("get_qc2_summary");
  }

  if (/\bovertime\b|\b\bot\b/i.test(lower)) {
    push("get_overtime_summary");
  }

  if (/\broster\b|\babsent\b|\bunexpected\b|\bon duty\b/i.test(lower)) {
    push("get_roster_comparison");
  }

  if (/\b(issue|revert|wrong[_ ]folder|correction|flag)s?\b/i.test(lower) && !/\bdefinition\b/i.test(lower)) {
    push("get_issue_summary");
  }

  if (
    /\bperformance\b|\bthroughput\b|\bedit time\b|\bqc time\b|\btarget achievement\b|\bsubmitted\b|\bedits started\b/i.test(
      lower
    )
  ) {
    push("get_shift_performance", {
      includeEmployeeRows: /\bemployee|designer|who\b/i.test(lower),
    });
  }

  if (/\bshift dashboard\b|\blive shift\b|\bright now\b/i.test(lower)) {
    push("get_shift_dashboard");
  }

  const employeeId = message.match(/\b(?:employee(?:\s*id)?|emp)\s*[:=]?\s*([A-Za-z0-9_-]{2,32})\b/i)?.[1];
  if (employeeId && /\bemployee\b|\bdesigner\b|\bqc\b/i.test(lower)) {
    push("get_employee_performance", { employeeId });
  }

  const clientId = message.match(/\bclient(?:\s*id)?\s*[:=]?\s*([A-Za-z0-9_-]{2,64})\b/i)?.[1];
  if (clientId) {
    push("get_client_category_analytics", { clientId });
  }

  const orderSearch = message.match(/\border\s+(?:named|called)?\s*["']?([^"'\n]{3,80})["']?/i)?.[1];
  if (orderSearch || /\bfind order\b|\blookup order\b|\bsearch order\b/i.test(lower)) {
    push("lookup_order_operations", {
      search: orderSearch?.trim() ?? extractLooseSearch(message),
    });
  }

  const workflowId = message.match(/\bworkflow(?:\s*item)?(?:\s*id)?\s*[:=]?\s*([a-z0-9_-]{8,})\b/i)?.[1];
  if (workflowId) {
    push("lookup_workflow_trace", { workflowItemId: workflowId });
  }

  if (
    calls.length === 0 ||
    /\boverview\b|\bcommand center\b|\bhow many\b|\bneed correction\b|\bneed qc\b|\bkpi\b/i.test(lower)
  ) {
    push("get_admin_overview");
  }

  return calls.slice(0, 3);
}

/**
 * Analyze packet: always include overview + issues + agent health, then any
 * domain-specific tools from the question (capped).
 */
export function selectAnalyzeToolCalls(message: string): ToolCallRequest[] {
  const base: ToolCallRequest[] = [
    { tool: "get_admin_overview" },
    { tool: "get_issue_summary" },
    { tool: "get_agent_health" },
  ];
  const specific = selectToolCalls(message).filter(
    (c) => !base.some((b) => b.tool === c.tool)
  );
  const merged = [...base, ...specific];
  const seen = new Set<string>();
  const out: ToolCallRequest[] = [];
  for (const call of merged) {
    if (seen.has(call.tool)) continue;
    seen.add(call.tool);
    out.push(call);
  }
  return out.slice(0, 4);
}

export function routeAssistantQuestion(message: string): AssistantRouteKind {
  if (looksLikeAnalyzeQuestion(message)) return "analyze";
  const live = looksLikeLiveDataQuestion(message);
  const docs = looksLikeDocsQuestion(message);
  if (live && !docs) return "tools";
  if (docs && !live) return "docs";
  if (live) return "tools";
  return "docs";
}

function extractLooseSearch(message: string): string | undefined {
  const cleaned = message
    .replace(/\b(find|lookup|search|order|named|called|please|show|me|the)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length >= 3 ? cleaned.slice(0, 80) : undefined;
}
