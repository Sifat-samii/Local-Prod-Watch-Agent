import { DatabaseSync } from "node:sqlite";
import type { AgentEventPayload } from "@production-tracker/shared-types";

export interface QueueOptions {
  dbPath: string;
  maxAttempts: number;
  initialRetryMs: number;
  maxRetryMs: number;
  deadLetterRetentionMs: number;
}

export interface QueuedEventRow {
  id: string;
  order_id: string;
  payload_json: string;
  sequence: number;
  status: "pending" | "dead";
  attempts: number;
  last_error: string | null;
  created_at: string;
  next_retry_at: string | null;
}

export interface ClaimedEvent {
  id: string;
  orderId: string;
  payload: AgentEventPayload;
  attempts: number;
}

export interface QueueStats {
  pending: number;
  dead: number;
}

/**
 * Durable, crash-safe event queue backed by SQLite (WAL mode) via Node's
 * built-in `node:sqlite` module — no native build step required.
 *
 * Ordering guarantee: events for the same order are delivered in `sequence`
 * order. `claimBatch` returns the contiguous deliverable prefix for each order,
 * so bursts from one order share an HTTP request without allowing an event to
 * jump over an earlier event that is waiting for retry.
 */
export class EventQueue {
  private db: DatabaseSync;
  private readonly opts: QueueOptions;

  constructor(opts: QueueOptions) {
    this.opts = opts;
    this.db = new DatabaseSync(opts.dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.migrate();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS queued_events (
        id            TEXT PRIMARY KEY,
        order_id      TEXT NOT NULL,
        payload_json  TEXT NOT NULL,
        sequence      INTEGER NOT NULL,
        status        TEXT NOT NULL DEFAULT 'pending',
        attempts      INTEGER NOT NULL DEFAULT 0,
        last_error    TEXT,
        created_at    TEXT NOT NULL,
        next_retry_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_queue_status ON queued_events(status, next_retry_at);
      CREATE INDEX IF NOT EXISTS idx_queue_order_seq ON queued_events(order_id, sequence);

      CREATE TABLE IF NOT EXISTS order_sequence (
        order_id TEXT PRIMARY KEY,
        last_seq INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private nextSequence(orderId: string): number {
    const row = this.db
      .prepare("SELECT last_seq FROM order_sequence WHERE order_id = ?")
      .get(orderId) as { last_seq: number } | undefined;
    const next = (row?.last_seq ?? 0) + 1;
    this.db
      .prepare(
        `INSERT INTO order_sequence (order_id, last_seq) VALUES (?, ?)
         ON CONFLICT(order_id) DO UPDATE SET last_seq = excluded.last_seq`
      )
      .run(orderId, next);
    return next;
  }

  /** Persist an event as pending. Returns the assigned per-order sequence. */
  enqueue(payload: AgentEventPayload): number {
    const id = payload.eventId;
    if (!id) throw new Error("Event must have an eventId before enqueue");
    const orderId = payload.orderId ?? "__no_order__";

    return this.transaction(() => {
      const sequence = this.nextSequence(orderId);
      this.db
        .prepare(
          `INSERT OR IGNORE INTO queued_events
             (id, order_id, payload_json, sequence, status, attempts, created_at)
           VALUES (?, ?, ?, ?, 'pending', 0, ?)`
        )
        .run(id, orderId, JSON.stringify(payload), sequence, new Date().toISOString());
      return sequence;
    });
  }

  /** Return up to `limit` events while preserving each order's FIFO prefix. */
  claimBatch(limit: number, now: Date = new Date()): ClaimedEvent[] {
    const nowIso = now.toISOString();
    const rows = this.db
      .prepare(
        `SELECT * FROM queued_events e
         WHERE e.status = 'pending'
           AND (e.next_retry_at IS NULL OR e.next_retry_at <= ?)
           AND NOT EXISTS (
             SELECT 1 FROM queued_events b
             WHERE b.order_id = e.order_id
               AND b.status = 'pending'
               AND b.sequence < e.sequence
               AND b.next_retry_at IS NOT NULL
               AND b.next_retry_at > ?
           )
         ORDER BY e.created_at ASC, e.sequence ASC
         LIMIT ?`
      )
      .all(nowIso, nowIso, limit) as unknown as QueuedEventRow[];

    return rows.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      payload: JSON.parse(row.payload_json) as AgentEventPayload,
      attempts: row.attempts,
    }));
  }

  /** Remove successfully delivered events. */
  markDelivered(ids: string[]) {
    if (ids.length === 0) return;
    const stmt = this.db.prepare("DELETE FROM queued_events WHERE id = ?");
    this.transaction(() => {
      for (const id of ids) stmt.run(id);
    });
  }

  /**
   * Record a transport failure. Increments attempts and schedules the next
   * retry with exponential backoff, or moves the event to the dead-letter
   * state once `maxAttempts` is exceeded.
   */
  markFailed(ids: string[], error: string, now: Date = new Date()) {
    if (ids.length === 0) return;
    const select = this.db.prepare("SELECT attempts FROM queued_events WHERE id = ?");
    const toPending = this.db.prepare(
      "UPDATE queued_events SET attempts = ?, last_error = ?, next_retry_at = ? WHERE id = ?"
    );
    const toDead = this.db.prepare(
      "UPDATE queued_events SET attempts = ?, last_error = ?, status = 'dead', next_retry_at = NULL WHERE id = ?"
    );

    this.transaction(() => {
      for (const id of ids) {
        const row = select.get(id) as { attempts: number } | undefined;
        if (!row) continue;
        const attempts = row.attempts + 1;
        if (attempts >= this.opts.maxAttempts) {
          toDead.run(attempts, error, id);
        } else {
          const delay = Math.min(
            this.opts.initialRetryMs * 2 ** (attempts - 1),
            this.opts.maxRetryMs
          );
          const nextRetry = new Date(now.getTime() + delay).toISOString();
          toPending.run(attempts, error, nextRetry, id);
        }
      }
    });
  }

  /** Delete dead-letter events older than the retention window. */
  pruneDeadLetters(now: Date = new Date()): number {
    const cutoff = new Date(now.getTime() - this.opts.deadLetterRetentionMs).toISOString();
    const result = this.db
      .prepare("DELETE FROM queued_events WHERE status = 'dead' AND created_at < ?")
      .run(cutoff);
    return Number(result.changes);
  }

  /** List dead-letter events (for inspection / export). */
  listDeadLetters(limit = 1000): QueuedEventRow[] {
    return this.db
      .prepare("SELECT * FROM queued_events WHERE status = 'dead' ORDER BY created_at ASC LIMIT ?")
      .all(limit) as unknown as QueuedEventRow[];
  }

  /**
   * Return dead-letter events to the pending state so the delivery loop resends
   * them. Resets attempts and retry schedule. Returns the number replayed.
   */
  replayDeadLetters(ids?: string[]): number {
    if (ids && ids.length === 0) return 0;
    if (ids) {
      const stmt = this.db.prepare(
        "UPDATE queued_events SET status = 'pending', attempts = 0, last_error = NULL, next_retry_at = NULL WHERE id = ? AND status = 'dead'"
      );
      let n = 0;
      this.transaction(() => {
        for (const id of ids) n += Number(stmt.run(id).changes);
      });
      return n;
    }
    const result = this.db
      .prepare(
        "UPDATE queued_events SET status = 'pending', attempts = 0, last_error = NULL, next_retry_at = NULL WHERE status = 'dead'"
      )
      .run();
    return Number(result.changes);
  }

  /** Permanently delete dead-letter events. Returns the number removed. */
  purgeDeadLetters(ids?: string[]): number {
    if (ids && ids.length === 0) return 0;
    if (ids) {
      const stmt = this.db.prepare("DELETE FROM queued_events WHERE id = ? AND status = 'dead'");
      let n = 0;
      this.transaction(() => {
        for (const id of ids) n += Number(stmt.run(id).changes);
      });
      return n;
    }
    const result = this.db.prepare("DELETE FROM queued_events WHERE status = 'dead'").run();
    return Number(result.changes);
  }

  stats(): QueueStats {
    const pending = this.db
      .prepare("SELECT COUNT(*) AS n FROM queued_events WHERE status = 'pending'")
      .get() as { n: number };
    const dead = this.db
      .prepare("SELECT COUNT(*) AS n FROM queued_events WHERE status = 'dead'")
      .get() as { n: number };
    return { pending: Number(pending.n), dead: Number(dead.n) };
  }

  close() {
    this.db.close();
  }
}
