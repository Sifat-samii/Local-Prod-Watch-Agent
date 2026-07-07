import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PairingTracker, type PairingEmitter } from "../pairing";
import type { WatchEntry } from "../types";

const ORDER: WatchEntry = {
  orderId: "order-1",
  orderPath: path.resolve("/orders/ClientA/Category1"),
};

function makeEmitter() {
  return {
    moved: vi.fn(),
    deleted: vi.fn(),
    removedFromDesigner: vi.fn(),
  } satisfies PairingEmitter;
}

const MOVE_PAIR_MS = 800;

function makeTracker(emitter: PairingEmitter, sizeToleranceRatio = 0.1) {
  return new PairingTracker({ movePairMs: MOVE_PAIR_MS, sizeToleranceRatio }, emitter);
}

describe("PairingTracker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("emits file_moved when an add follows an unlink within the window", () => {
    const emitter = makeEmitter();
    const tracker = makeTracker(emitter);

    const from = path.join(ORDER.orderPath, "Abul Kalam_1474", "img.jpg");
    const to = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");

    tracker.scheduleUnlink(ORDER, from, "img.jpg");
    const paired = tracker.tryPair(ORDER, to, "img.jpg");

    expect(paired).toBe(true);
    expect(emitter.moved).toHaveBeenCalledWith(ORDER, from, to, "img.jpg", undefined);

    vi.advanceTimersByTime(MOVE_PAIR_MS * 2);
    expect(emitter.deleted).not.toHaveBeenCalled();
    expect(emitter.removedFromDesigner).not.toHaveBeenCalled();
  });

  it("emits file_deleted when an unlink is not paired (non-designer path)", () => {
    const emitter = makeEmitter();
    const tracker = makeTracker(emitter);

    const from = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");
    tracker.scheduleUnlink(ORDER, from, "img.jpg");

    vi.advanceTimersByTime(MOVE_PAIR_MS + 1);

    expect(emitter.deleted).toHaveBeenCalledWith(ORDER, from, "img.jpg");
    expect(emitter.moved).not.toHaveBeenCalled();
    expect(emitter.removedFromDesigner).not.toHaveBeenCalled();
  });

  it("emits file_removed_from_designer for unpaired designer-folder unlinks", () => {
    const emitter = makeEmitter();
    const tracker = makeTracker(emitter);

    const from = path.join(ORDER.orderPath, "Abul Kalam_1474", "img.jpg");
    tracker.scheduleUnlink(ORDER, from, "img.jpg");

    vi.advanceTimersByTime(MOVE_PAIR_MS + 1);

    expect(emitter.removedFromDesigner).toHaveBeenCalledWith(ORDER, from, "img.jpg");
    expect(emitter.deleted).not.toHaveBeenCalled();
  });

  it("tryPair returns false when there is no pending unlink", () => {
    const emitter = makeEmitter();
    const tracker = makeTracker(emitter);
    const to = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");
    expect(tracker.tryPair(ORDER, to, "img.jpg")).toBe(false);
    expect(emitter.moved).not.toHaveBeenCalled();
  });

  it("clearOrder cancels pending unlinks so nothing is emitted", () => {
    const emitter = makeEmitter();
    const tracker = makeTracker(emitter);

    const from = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");
    tracker.scheduleUnlink(ORDER, from, "img.jpg");
    tracker.clearOrder(ORDER.orderId);

    vi.advanceTimersByTime(MOVE_PAIR_MS * 2);
    expect(emitter.deleted).not.toHaveBeenCalled();
    expect(emitter.removedFromDesigner).not.toHaveBeenCalled();
  });

  it("matching filenames are case-insensitive for pairing", () => {
    const emitter = makeEmitter();
    const tracker = makeTracker(emitter);

    const from = path.join(ORDER.orderPath, "Abul Kalam_1474", "IMG.JPG");
    const to = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");

    tracker.scheduleUnlink(ORDER, from, "IMG.JPG");
    expect(tracker.tryPair(ORDER, to, "img.jpg")).toBe(true);
    expect(emitter.moved).toHaveBeenCalledWith(ORDER, from, to, "img.jpg", undefined);
  });

  describe("size-aware pairing", () => {
    it("pairs when sizes match within tolerance", () => {
      const emitter = makeEmitter();
      const tracker = makeTracker(emitter);

      const from = path.join(ORDER.orderPath, "Abul Kalam_1474", "img.jpg");
      const to = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");

      tracker.scheduleUnlink(ORDER, from, "img.jpg", 1_000_000);
      expect(tracker.tryPair(ORDER, to, "img.jpg", 1_050_000)).toBe(true);
      expect(emitter.moved).toHaveBeenCalledWith(ORDER, from, to, "img.jpg", 1_050_000);
    });

    it("does not pair when sizes differ beyond tolerance", () => {
      const emitter = makeEmitter();
      const tracker = makeTracker(emitter);

      const from = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");
      const to = path.join(ORDER.orderPath, "_QC_Done", "img.jpg");

      tracker.scheduleUnlink(ORDER, from, "img.jpg", 1_000_000);
      // Very different size -> treat as unrelated file.
      expect(tracker.tryPair(ORDER, to, "img.jpg", 250_000)).toBe(false);
      expect(emitter.moved).not.toHaveBeenCalled();

      // The original unlink still flushes as a delete.
      vi.advanceTimersByTime(MOVE_PAIR_MS + 1);
      expect(emitter.deleted).toHaveBeenCalledWith(ORDER, from, "img.jpg");
    });

    it("falls back to name-only pairing when a size is unknown", () => {
      const emitter = makeEmitter();
      const tracker = makeTracker(emitter);

      const from = path.join(ORDER.orderPath, "Abul Kalam_1474", "img.jpg");
      const to = path.join(ORDER.orderPath, "_Need_QC", "img.jpg");

      tracker.scheduleUnlink(ORDER, from, "img.jpg"); // no size known for unlink
      expect(tracker.tryPair(ORDER, to, "img.jpg", 999)).toBe(true);
      expect(emitter.moved).toHaveBeenCalledWith(ORDER, from, to, "img.jpg", 999);
    });
  });
});
