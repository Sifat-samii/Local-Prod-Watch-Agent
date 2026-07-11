import type { AgentConfig } from "./config";
import type { ApiClient } from "./api";
import type { DeliveryLoop } from "./delivery";
import type { EventQueue } from "./queue";
import type { WatchManager } from "./watchers";
import type { Logger } from "./logger";

/**
 * Periodically reports agent health to the web app so operators can see the
 * agent is alive, how deep the queue is, and whether events are dead-lettering.
 */
export class Heartbeat {
  private readonly config: AgentConfig;
  private readonly agentId: string;
  private readonly api: ApiClient;
  private readonly queue: EventQueue;
  private readonly delivery: DeliveryLoop;
  private readonly watchManager: WatchManager;
  private readonly logger: Logger;
  private readonly startedAt = new Date().toISOString();
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(deps: {
    config: AgentConfig;
    agentId: string;
    api: ApiClient;
    queue: EventQueue;
    delivery: DeliveryLoop;
    watchManager: WatchManager;
    logger: Logger;
  }) {
    this.config = deps.config;
    this.agentId = deps.agentId;
    this.api = deps.api;
    this.queue = deps.queue;
    this.delivery = deps.delivery;
    this.watchManager = deps.watchManager;
    this.logger = deps.logger;
  }

  async send(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const stats = this.queue.stats();
      const result = await this.api.sendHeartbeat({
        agentId: this.agentId,
        hostname: this.config.hostname,
        version: this.config.version,
        profile: this.config.profile,
        startedAt: this.startedAt,
        watchedOrderCount: this.watchManager.activeOrderIds().length,
        queueDepth: stats.pending,
        deadLetterCount: stats.dead,
        lastSuccessfulIngestAt: this.delivery.lastSuccessfulIngestAt,
        lastError: null,
      });
      if (!result.ok) {
        this.logger.warn("heartbeat_failed", { status: result.status, error: result.error });
      } else if (stats.dead > 0) {
        this.logger.warn("dead_letters_present", { deadLetterCount: stats.dead });
      }
    } finally {
      this.running = false;
    }
  }

  start() {
    void this.send();
    this.timer = setInterval(() => void this.send(), this.config.heartbeatMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
