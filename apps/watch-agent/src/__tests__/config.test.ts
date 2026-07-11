import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function withTempCwd<T>(fn: (dir: string) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pt-agent-config-"));
  dirs.push(dir);
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    return fn(dir);
  } finally {
    process.chdir(cwd);
  }
}

describe("loadConfig", () => {
  it("loads apps/watch-agent .env when using process.env", () => {
    withTempCwd((dir) => {
      fs.writeFileSync(
        path.join(dir, ".env"),
        [
          "API_URL=http://example.local:3000",
          "AGENT_API_KEY=from-dotenv",
          "AGENT_PROFILE=network",
        ].join("\n")
      );

      const previous = {
        API_URL: process.env.API_URL,
        AGENT_API_KEY: process.env.AGENT_API_KEY,
        AGENT_PROFILE: process.env.AGENT_PROFILE,
      };
      delete process.env.API_URL;
      delete process.env.AGENT_API_KEY;
      delete process.env.AGENT_PROFILE;

      try {
        const config = loadConfig();
        expect(config.apiUrl).toBe("http://example.local:3000");
        expect(config.agentKey).toBe("from-dotenv");
        expect(config.profile).toBe("network");
      } finally {
        for (const [key, value] of Object.entries(previous)) {
          if (value == null) delete process.env[key];
          else process.env[key] = value;
        }
      }
    });
  });

  it("does not let .env override existing environment variables", () => {
    withTempCwd((dir) => {
      fs.writeFileSync(path.join(dir, ".env"), "AGENT_API_KEY=from-dotenv\n");

      const config = loadConfig({
        ...process.env,
        AGENT_API_KEY: "from-process",
      } as NodeJS.ProcessEnv);

      expect(config.agentKey).toBe("from-process");
      expect(config.requestTimeoutMs).toBe(30_000);
    });
  });

  it("accepts a custom API request timeout", () => {
    const config = loadConfig({
      ...process.env,
      API_REQUEST_TIMEOUT_MS: "45000",
    } as NodeJS.ProcessEnv);

    expect(config.requestTimeoutMs).toBe(45_000);
  });
});
