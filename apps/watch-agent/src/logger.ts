import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  unlinkSync,
} from "fs";
import path from "path";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LoggerOptions {
  level: LogLevel;
  /** Directory for the rotating log file, or null to log to stdout only. */
  logPath: string | null;
  maxFileBytes: number;
  maxFiles: number;
  base?: Record<string, unknown>;
}

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

/** No-op logger for tests and as a safe fallback. */
export const silentLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};

function rotate(file: string, incomingBytes: number, maxFileBytes: number, maxFiles: number) {
  let size = 0;
  try {
    size = statSync(file).size;
  } catch {
    return;
  }
  if (size + incomingBytes <= maxFileBytes) return;

  for (let i = maxFiles - 1; i >= 1; i--) {
    const src = `${file}.${i}`;
    const dst = `${file}.${i + 1}`;
    if (existsSync(src)) {
      try {
        renameSync(src, dst);
      } catch {
        /* ignore */
      }
    }
  }
  try {
    renameSync(file, `${file}.1`);
  } catch {
    /* ignore */
  }
  const overflow = `${file}.${maxFiles + 1}`;
  if (existsSync(overflow)) {
    try {
      unlinkSync(overflow);
    } catch {
      /* ignore */
    }
  }
}

/** Creates a JSON-line logger writing to stdout and (optionally) a rotating file. */
export function createLogger(opts: LoggerOptions): Logger {
  const threshold = LEVEL_ORDER[opts.level] ?? LEVEL_ORDER.info;
  let logFile: string | null = null;

  if (opts.logPath) {
    try {
      mkdirSync(opts.logPath, { recursive: true });
      logFile = path.join(opts.logPath, "watch-agent.log");
    } catch {
      logFile = null;
    }
  }

  function write(level: LogLevel, msg: string, fields?: Record<string, unknown>) {
    if (LEVEL_ORDER[level] < threshold) return;
    const record = {
      ts: new Date().toISOString(),
      level,
      msg,
      ...opts.base,
      ...fields,
    };
    const line = JSON.stringify(record);

    const stream = level === "error" || level === "warn" ? process.stderr : process.stdout;
    stream.write(line + "\n");

    if (logFile) {
      try {
        rotate(logFile, line.length + 1, opts.maxFileBytes, opts.maxFiles);
        appendFileSync(logFile, line + "\n");
      } catch {
        /* logging must never throw */
      }
    }
  }

  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
  };
}
