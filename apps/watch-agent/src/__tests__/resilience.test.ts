import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { loadConfig } from "../config";
import { WatchManager } from "../watchers";

const managers: WatchManager[] = [];
afterEach(async () => {
  for (const m of managers.splice(0)) await m.closeAll();
});

function setup() {
  const captured: AgentEventPayload[] = [];
  const config = loadConfig({ ...process.env } as NodeJS.ProcessEnv);
  const manager = new WatchManager(config, (p) => captured.push(p));
  managers.push(manager);
  return { captured, manager };
}

describe("WatchManager resilience (unavailable paths)", () => {
  it("does not throw when watching a non-existent order path (e.g. offline UNC share)", () => {
    const { manager } = setup();
    const missing = path.resolve("/definitely/not/here/order-x");
    expect(() => manager.startWatch({ orderId: "X", orderPath: missing })).not.toThrow();
    expect(manager.activeOrderIds()).toContain("X");
  });

  it("does not throw when a Final Done path is unavailable", () => {
    const { manager } = setup();
    const missing = path.resolve("/definitely/not/here/order-y");
    const finalDone = path.resolve("/definitely/not/here/_Final Done/Main/Cat");
    expect(() => manager.startWatch({ orderId: "Y", orderPath: missing }, finalDone)).not.toThrow();
  });

  it("can still emit reconciliation for an order whose disk path is unavailable", () => {
    const { captured, manager } = setup();
    const missing = path.resolve("/definitely/not/here/order-z");
    manager.startWatch({ orderId: "Z", orderPath: missing });
    captured.length = 0;
    manager.reconcileAllOrders();
    expect(captured.filter((e) => e.eventType === "reconciliation" && e.orderId === "Z")).toHaveLength(1);
  });

  it("stops watches cleanly even if the path never existed", () => {
    const { manager } = setup();
    const missing = path.resolve("/definitely/not/here/order-w");
    manager.startWatch({ orderId: "W", orderPath: missing });
    expect(() => manager.stopWatch("W")).not.toThrow();
    expect(manager.activeOrderIds()).not.toContain("W");
  });
});
