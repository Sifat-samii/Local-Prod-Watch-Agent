import { writeFileSync } from "fs";
import { loadConfig } from "./config";
import { EventQueue } from "./queue";

/**
 * Operator CLI for the durable queue's dead-letter events.
 *
 *   tsx src/cli.ts stats
 *   tsx src/cli.ts dlq:list
 *   tsx src/cli.ts dlq:export <file.json>
 *   tsx src/cli.ts dlq:replay [eventId ...]
 *   tsx src/cli.ts dlq:purge  [eventId ...]
 */
function openQueue(): EventQueue {
  const config = loadConfig();
  return new EventQueue({
    dbPath: config.queuePath,
    maxAttempts: config.queueMaxAttempts,
    initialRetryMs: config.queueInitialRetryMs,
    maxRetryMs: config.queueMaxRetryMs,
    deadLetterRetentionMs: config.deadLetterRetentionMs,
  });
}

function printUsage() {
  console.log(
    [
      "Watch Agent queue CLI",
      "",
      "Usage:",
      "  stats                     Show pending/dead counts",
      "  dlq:list                  List dead-letter events",
      "  dlq:export <file.json>    Write dead-letter events to a JSON file",
      "  dlq:replay [ids...]       Requeue dead letters (all if no ids)",
      "  dlq:purge  [ids...]       Delete dead letters (all if no ids)",
    ].join("\n")
  );
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") {
    printUsage();
    return;
  }

  const queue = openQueue();
  try {
    switch (command) {
      case "stats": {
        console.log(JSON.stringify(queue.stats(), null, 2));
        break;
      }
      case "dlq:list": {
        const rows = queue.listDeadLetters();
        console.log(`${rows.length} dead-letter event(s):`);
        for (const row of rows) {
          console.log(
            `  ${row.id}  order=${row.order_id}  attempts=${row.attempts}  ` +
              `created=${row.created_at}  error=${(row.last_error ?? "").slice(0, 120)}`
          );
        }
        break;
      }
      case "dlq:export": {
        const file = args[0];
        if (!file) {
          console.error("Usage: dlq:export <file.json>");
          process.exitCode = 1;
          break;
        }
        const rows = queue.listDeadLetters();
        writeFileSync(file, JSON.stringify(rows, null, 2), "utf8");
        console.log(`Exported ${rows.length} dead-letter event(s) to ${file}`);
        break;
      }
      case "dlq:replay": {
        const n = queue.replayDeadLetters(args.length ? args : undefined);
        console.log(`Requeued ${n} dead-letter event(s)`);
        break;
      }
      case "dlq:purge": {
        const n = queue.purgeDeadLetters(args.length ? args : undefined);
        console.log(`Purged ${n} dead-letter event(s)`);
        break;
      }
      default: {
        console.error(`Unknown command: ${command}`);
        printUsage();
        process.exitCode = 1;
      }
    }
  } finally {
    queue.close();
  }
}

main();
