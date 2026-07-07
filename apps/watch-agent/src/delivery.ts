import type { AgentConfig } from "./config";
import type { ApiClient } from "./api";
import type { EventQueue } from "./queue";
import { silentLogger, type Logger } from "./logger";

/**
 * Drains the durable queue to the API. This is the ONLY path that performs
 * HTTP delivery — chokidar handlers merely enqueue. Runs a single sequential
 * loop so per-order ordering from the queue is preserved on the wire.
 */
export class DeliveryLoop {
  private readonly queue: EventQueue;
  private readonly api: ApiClient;
  private readonly config: AgentConfig;
  private readonly logger: Logger;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private stopped = false;
  private pruneCounter = 0;

  lastSuccessfulIngestAt: string | null = null;

  /** Called once after a successful batch delivery following transport failure(s). */
  onRecovered: (() => void) | null = null;

  private hadTransportFailure = false;

  constructor(queue: EventQueue, api: ApiClient, config: AgentConfig, logger: Logger = silentLogger) {
    this.queue = queue;
    this.api = api;
    this.config = config;
    this.logger = logger;
  }

  start() {
    this.stopped = false;
    this.scheduleNext(0);
  }

  private scheduleNext(delayMs: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.tick(), delayMs);
  }

  private async tick() {
    if (this.running) {
      this.scheduleNext(this.config.queueFlushMs);
      return;
    }
    this.running = true;
    try {
      await this.flushOnce();
    } catch (e) {
      this.logger.error("delivery_loop_error", { error: e instanceof Error ? e.message : String(e) });
    } finally {
      this.running = false;
      this.maybePrune();
      this.scheduleNext(this.config.queueFlushMs);
    }
  }

  /** Claim and deliver a single batch. Exposed for tests. */
  async flushOnce(): Promise<{ delivered: number; failed: number }> {
    const batch = this.queue.claimBatch(this.config.queueBatchSize);
    if (batch.length === 0) return { delivered: 0, failed: 0 };

    const ids = batch.map((e) => e.id);
    const payloads = batch.map((e) => e.payload);
    const result = await this.api.postEvents(payloads);

    if (result.ok) {
      this.queue.markDelivered(ids);
      this.lastSuccessfulIngestAt = new Date().toISOString();
      this.logger.debug("batch_delivered", { count: ids.length });
      if (this.hadTransportFailure) {
        this.hadTransportFailure = false;
        this.onRecovered?.();
      }
      return { delivered: ids.length, failed: 0 };
    }

    const reason = result.status ? `HTTP ${result.status}: ${result.error ?? ""}` : result.error ?? "network error";
    this.queue.markFailed(ids, reason.slice(0, 500));
    this.hadTransportFailure = true;
    this.logger.error("delivery_failed", { count: ids.length, reason });
    return { delivered: 0, failed: ids.length };
  }

  private maybePrune() {
    this.pruneCounter += 1;
    if (this.pruneCounter % 500 !== 0) return;
    const removed = this.queue.pruneDeadLetters();
    if (removed > 0) this.logger.info("dead_letters_pruned", { removed });
  }

  stop() {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
