import type { AgentEventPayload } from "@production-tracker/shared-types";
import type { AgentConfig } from "./config";

export interface WatchListEntry {
  orderId: string;
  folderPath: string;
  finalDonePath?: string | null;
}

export interface PostResult {
  ok: boolean;
  status: number;
  error?: string;
}

export interface HeartbeatPayload {
  agentId: string;
  hostname: string;
  version: string;
  profile: string;
  startedAt: string;
  watchedOrderCount: number;
  queueDepth: number;
  deadLetterCount: number;
  lastSuccessfulIngestAt: string | null;
  lastError: string | null;
}

/** Thin HTTP client for the web app ingest API. */
export class ApiClient {
  private readonly apiUrl: string;
  private readonly agentKey: string;
  private readonly requestTimeoutMs: number;

  constructor(config: Pick<AgentConfig, "apiUrl" | "agentKey" | "requestTimeoutMs">) {
    this.apiUrl = config.apiUrl.replace(/\/+$/, "");
    this.agentKey = config.agentKey;
    this.requestTimeoutMs = config.requestTimeoutMs;
  }

  private get ingestUrl() {
    return `${this.apiUrl}/api/events/ingest`;
  }

  private request(input: string, init?: RequestInit) {
    return fetch(input, {
      ...init,
      signal: AbortSignal.timeout(this.requestTimeoutMs),
    });
  }

  /** Deliver a batch of events. Only transport-level success (2xx) is `ok`. */
  async postEvents(events: AgentEventPayload[]): Promise<PostResult> {
    if (events.length === 0) return { ok: true, status: 200 };
    try {
      const res = await this.request(this.ingestUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-agent-key": this.agentKey,
        },
        body: JSON.stringify({ events }),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, status: res.status, error: text };
      }
      return { ok: true, status: res.status };
    } catch (e) {
      return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Report agent health. Best-effort; failures are swallowed by the caller. */
  async sendHeartbeat(payload: HeartbeatPayload): Promise<PostResult> {
    try {
      const res = await this.request(`${this.apiUrl}/api/events/agent-heartbeat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-agent-key": this.agentKey,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { ok: false, status: res.status, error: await res.text() };
      return { ok: true, status: res.status };
    } catch (e) {
      return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Fetch the active watch list. Returns null on failure so callers can skip. */
  async fetchWatches(): Promise<WatchListEntry[] | null> {
    try {
      const res = await this.request(this.ingestUrl, {
        headers: { "x-agent-key": this.agentKey },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { watches: WatchListEntry[] };
      return data.watches ?? [];
    } catch {
      return null;
    }
  }
}
