import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { loadConfig } from "../config";
import { WatchManager } from "../watchers";

const managers: WatchManager[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const m of managers.splice(0)) await m.closeAll();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup() {
  const captured: AgentEventPayload[] = [];
  const config = loadConfig({ ...process.env, AGENT_PROFILE: "local" } as NodeJS.ProcessEnv);
  const manager = new WatchManager(config, (p) => captured.push(p));
  managers.push(manager);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pt-recon-"));
  dirs.push(dir);
  return { captured, manager, dir };
}

describe("WatchManager reconcile scheduling", () => {
  it("reconcileAllOrders emits a reconciliation event per order", () => {
    const { captured, manager, dir } = setup();
    manager.startWatch({ orderId: "A", orderPath: dir });
    captured.length = 0;

    manager.reconcileAllOrders();

    const reconciles = captured.filter((e) => e.eventType === "reconciliation");
    expect(reconciles).toHaveLength(1);
    expect(reconciles[0]!.orderId).toBe("A");
  });

  it("reconcileIdleOrders emits only for orders idle beyond the threshold", () => {
    const { captured, manager, dir } = setup();
    const start = Date.now();
    manager.startWatch({ orderId: "A", orderPath: dir });
    captured.length = 0;

    // Not idle yet.
    manager.reconcileIdleOrders(30_000, start);
    expect(captured.filter((e) => e.eventType === "reconciliation")).toHaveLength(0);

    // Idle well past the threshold.
    manager.reconcileIdleOrders(30_000, start + 60_000);
    expect(captured.filter((e) => e.eventType === "reconciliation")).toHaveLength(1);
  });

  it("does not re-reconcile an order that was just reconciled", () => {
    const { captured, manager, dir } = setup();
    const start = Date.now();
    manager.startWatch({ orderId: "A", orderPath: dir });
    captured.length = 0;

    manager.reconcileIdleOrders(30_000, start + 60_000);
    manager.reconcileIdleOrders(30_000, start + 61_000); // only 1s since last reconcile
    expect(captured.filter((e) => e.eventType === "reconciliation")).toHaveLength(1);
  });

  it("full reconcile events use reconcileScope full by default", () => {
    const { captured, manager, dir } = setup();
    manager.startWatch({ orderId: "A", orderPath: dir });
    captured.length = 0;
    manager.reconcileAllOrders();
    const evt = captured.find((e) => e.eventType === "reconciliation");
    expect(evt?.reconcileScope).toBe("full");
    expect(evt?.fileName).toBe("sync");
  });
});
