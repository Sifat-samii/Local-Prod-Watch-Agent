import { listAgentStatuses } from "@/lib/agent-status";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";

/** Live agent heartbeat snapshot — ignores workDate/shift filters. */
export async function getAgentHealthTool(): Promise<AssistantToolResult> {
  try {
    const agents = await listAgentStatuses();
    const healthy = agents.filter((a) => a.health === "healthy").length;
    const degraded = agents.filter((a) => a.health === "degraded").length;
    const offline = agents.filter((a) => a.health === "offline").length;

    return makeToolResult({
      tool: "get_agent_health",
      status: "ok",
      filters: {},
      metricIds: [],
      limitations: [
        "Live heartbeat snapshot only — agent uptime history is an unavailable metric.",
        "Filter context (workDate/shift) does not apply.",
      ],
      facts: [
        fact("agentCount", "Agents reporting", agents.length, "listAgentStatuses", "agents"),
        fact("healthy", "Healthy", healthy, "listAgentStatuses.health", "agents"),
        fact("degraded", "Degraded", degraded, "listAgentStatuses.health", "agents"),
        fact("offline", "Offline", offline, "listAgentStatuses.health", "agents"),
        ...agents.slice(0, 10).map((agent, index) =>
          fact(
            `agent.${index}.health`,
            `${agent.agentId} health`,
            agent.health,
            `listAgentStatuses[${index}].health`
          )
        ),
      ],
      data: { agents: agents.slice(0, 10) },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_agent_health",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Agent health tool failed",
    });
  }
}
