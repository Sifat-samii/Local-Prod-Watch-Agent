"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, RefreshCw } from "lucide-react";

type AgentHealth = "healthy" | "degraded" | "offline";

interface AgentStatus {
  agentId: string;
  hostname: string | null;
  version: string | null;
  profile: string | null;
  watchedOrderCount: number;
  queueDepth: number;
  deadLetterCount: number;
  secondsSinceSeen: number;
  health: AgentHealth;
}

const HEALTH_STYLES: Record<AgentHealth, { dot: string; label: string; text: string }> = {
  healthy: { dot: "bg-emerald-500", label: "Online", text: "text-emerald-600" },
  degraded: { dot: "bg-amber-500", label: "Degraded", text: "text-amber-600" },
  offline: { dot: "bg-red-500", label: "Offline", text: "text-red-600" },
};

function overallHealth(agents: AgentStatus[]): AgentHealth {
  if (agents.some((a) => a.health === "offline")) return "offline";
  if (agents.some((a) => a.health === "degraded")) return "degraded";
  return "healthy";
}

function formatAge(seconds: number): string {
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  return `${Math.round(seconds / 3600)}h ago`;
}

export function AgentStatusBadge() {
  const [agents, setAgents] = useState<AgentStatus[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/agent-status", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load agent status");
      const data = (await res.json()) as { agents: AgentStatus[] };
      setAgents(data.agents);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load agent status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  if (loading && !agents) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card/60 px-3 py-2 text-sm text-muted">
        <RefreshCw className="h-4 w-4 animate-spin" />
        <span>Checking watch agent…</span>
      </div>
    );
  }

  if (error && !agents) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-600">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  if (!agents || agents.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-card/50 px-3 py-2 text-sm text-muted">
        <Activity className="h-4 w-4" />
        <span>No watch agent has reported yet</span>
      </div>
    );
  }

  const overall = overallHealth(agents);
  const style = HEALTH_STYLES[overall];
  const totalDead = agents.reduce((sum, a) => sum + a.deadLetterCount, 0);

  return (
    <div className="rounded-xl border border-border bg-card/60 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className={`relative flex h-2.5 w-2.5`}>
            <span className={`absolute inline-flex h-full w-full rounded-full ${style.dot} opacity-60 ${overall === "healthy" ? "animate-ping" : ""}`} />
            <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${style.dot}`} />
          </span>
          <span className="text-sm font-medium">Watch Agent</span>
          <span className={`text-xs font-semibold ${style.text}`}>{style.label}</span>
        </div>
        {totalDead > 0 && (
          <span className="flex items-center gap-1 text-xs font-medium text-red-600">
            <AlertTriangle className="h-3.5 w-3.5" />
            {totalDead} dead-letter{totalDead === 1 ? "" : "s"}
          </span>
        )}
      </div>

      <ul className="mt-2 space-y-1.5">
        {agents.map((agent) => {
          const s = HEALTH_STYLES[agent.health];
          return (
            <li key={agent.agentId} className="flex items-center justify-between gap-3 text-xs text-muted">
              <span className="flex items-center gap-1.5 truncate">
                <span className={`h-2 w-2 rounded-full ${s.dot}`} />
                <span className="truncate font-medium text-foreground">
                  {agent.hostname ?? agent.agentId.slice(0, 8)}
                </span>
                {agent.profile && <span className="text-muted-foreground">· {agent.profile}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-3 tabular-nums">
                <span title="Watched orders">{agent.watchedOrderCount} orders</span>
                <span title="Queued events" className={agent.queueDepth > 100 ? "text-amber-600" : ""}>
                  q:{agent.queueDepth}
                </span>
                <span title="Last heartbeat">{formatAge(agent.secondsSinceSeen)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
