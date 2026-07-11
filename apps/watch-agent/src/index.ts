import { loadConfig, resolveAgentId } from "./config";
import { createLogger } from "./logger";
import { ApiClient } from "./api";
import { EventQueue } from "./queue";
import { DeliveryLoop } from "./delivery";
import { WatchManager } from "./watchers";
import { Heartbeat } from "./heartbeat";

const config = loadConfig();
const agentId = resolveAgentId(config);

const logger = createLogger({
  level: config.logLevel,
  logPath: config.logPath,
  maxFileBytes: config.logMaxBytes,
  maxFiles: config.logMaxFiles,
  base: { agentId, hostname: config.hostname },
});

const api = new ApiClient(config);

const queue = new EventQueue({
  dbPath: config.queuePath,
  maxAttempts: config.queueMaxAttempts,
  initialRetryMs: config.queueInitialRetryMs,
  maxRetryMs: config.queueMaxRetryMs,
  deadLetterRetentionMs: config.deadLetterRetentionMs,
});

const watchManager = new WatchManager(
  config,
  (payload) => {
    try {
      queue.enqueue(payload);
    } catch (e) {
      logger.error("enqueue_failed", { error: e instanceof Error ? e.message : String(e) });
    }
  },
  logger
);

const delivery = new DeliveryLoop(queue, api, config, logger);
delivery.onRecovered = () => {
  logger.info("api_recovered_triggering_full_reconcile");
  watchManager.reconcileAllOrders();
};

const heartbeat = new Heartbeat({ config, agentId, api, queue, delivery, watchManager, logger });

let syncInFlight = false;

async function syncWatches() {
  if (syncInFlight) return;
  syncInFlight = true;
  try {
    const list = await api.fetchWatches();
    if (!list) return;
    watchManager.sync(list);
  } finally {
    syncInFlight = false;
  }
}

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("shutdown_started", { signal });
  delivery.stop();
  heartbeat.stop();
  clearInterval(syncTimer);
  clearInterval(idleReconcileTimer);
  clearInterval(safetyReconcileTimer);
  try {
    await delivery.flushOnce();
  } catch {
    /* best effort */
  }
  await watchManager.closeAll();
  queue.close();
  logger.info("shutdown_complete", { signal });
  process.exit(0);
}

const startupStats = queue.stats();
logger.info("agent_started", {
  version: config.version,
  apiUrl: config.apiUrl,
  profile: config.profile,
  windowsPolling: config.isWindows,
  queuePath: config.queuePath,
  recoveredPending: startupStats.pending,
  recoveredDeadLetters: startupStats.dead,
});

delivery.start();
heartbeat.start();
void syncWatches();
const syncTimer = setInterval(() => void syncWatches(), config.syncMs);
const idleReconcileTimer = setInterval(
  () => watchManager.reconcileIdleOrders(config.idleReconcileMs),
  config.idleCheckMs
);
const safetyReconcileTimer = setInterval(
  () => watchManager.reconcileAllOrders(),
  config.safetyReconcileMs
);

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
