import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { registerOrderInventory } from "@/lib/state-engine";
import { recalculateOrderStatus } from "@/lib/workflow-reset";
import { reconcileFinalDoneFromDisk } from "@/lib/order-reconcile";
import { arrangeOrderToFinalDone, getQc2Preflight } from "@/lib/qc2-arrange";
import { getDeliveryDir } from "@/lib/qc2-delivery";

describe("qc2 arrange integration", () => {
  let shiftId: string;
  const cleanupOrders: string[] = [];
  const cleanupMains: string[] = [];
  const cleanupDirs: string[] = [];

  beforeAll(async () => {
    const shift = await prisma.shift.findFirst();
    if (!shift) throw new Error("Run pnpm db:seed before integration tests");
    shiftId = shift.id;
  });

  afterEach(async () => {
    for (const orderId of cleanupOrders.splice(0)) {
      await prisma.qc2ArrangeRun.deleteMany({ where: { orderId } });
      await prisma.fileInstance.deleteMany({ where: { workflowItem: { orderId } } });
      await prisma.fileEvent.deleteMany({ where: { orderId } });
      await prisma.fileFlag.deleteMany({ where: { orderId } });
      await prisma.workflowItem.deleteMany({ where: { orderId } });
      await prisma.orderAssignedDesigner.deleteMany({ where: { orderId } });
      await prisma.orderAssignedQc.deleteMany({ where: { orderId } });
      await prisma.order.delete({ where: { id: orderId } }).catch(() => {});
    }
    for (const mainId of cleanupMains.splice(0)) {
      await prisma.mainOrder.delete({ where: { id: mainId } }).catch(() => {});
    }
    for (const dir of cleanupDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  /**
   * Build an order whose files are all QC Completed (status `completed`) with a
   * physical file waiting in `_QC_Done`, ready for QC2 arrangement.
   */
  async function setupCompletedOrder(
    inventoryFiles: string[],
    options: { mainOrderId?: string; completeAll?: boolean } = {}
  ) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-qc2-src-"));
    const finalRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pt-qc2-final-"));
    cleanupDirs.push(dir, finalRoot);

    for (const inv of inventoryFiles) {
      const filePath = path.join(dir, ...inv.split("/"));
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "raw-image-data");
    }

    const finalDoneCat = path.join(finalRoot, "Main", "Category");
    await fs.mkdir(finalDoneCat, { recursive: true });

    const order = await prisma.order.create({
      data: {
        folderName: `QC2_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        folderPath: dir,
        avgEditMinutes: 15,
        status: "not_started",
        shiftId,
        finalDonePath: finalDoneCat,
        mainOrderId: options.mainOrderId ?? null,
      },
    });
    cleanupOrders.push(order.id);

    await registerOrderInventory(order.id, dir);

    const items = await prisma.workflowItem.findMany({ where: { orderId: order.id } });
    const completeAll = options.completeAll ?? true;
    const toComplete = completeAll ? items : items.slice(0, Math.max(items.length - 1, 0));

    for (const item of toComplete) {
      const editedName = `${item.baseName}.psd`;
      await prisma.workflowItem.update({
        where: { id: item.id },
        data: {
          status: "completed",
          completedFileName: editedName,
          completedAt: new Date(),
          qcName: "QC",
        },
      });
      const dirPart = getDeliveryDir(item.inventoryRelativePath);
      const qcDoneFile = path.join(
        dir,
        "_QC_Done",
        ...(dirPart ? dirPart.split("/") : []),
        editedName
      );
      await fs.mkdir(path.dirname(qcDoneFile), { recursive: true });
      await fs.writeFile(qcDoneFile, "qc-approved");
    }

    await recalculateOrderStatus(order.id);
    return { order, dir, finalRoot, finalDoneCat };
  }

  it("arranges a root-level file into Final Done and marks Final QC", async () => {
    const { order, finalDoneCat } = await setupCompletedOrder(["photo.jpg"]);

    const result = await arrangeOrderToFinalDone(order.id, { mode: "execute" });
    expect(result.ok).toBe(true);
    expect(result.moved).toBe(1);

    const target = path.join(finalDoneCat, "photo.psd");
    await expect(fs.access(target)).resolves.toBeUndefined();

    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id } });
    expect(item?.hasFinalQc).toBe(true);
    expect(item?.finalQcRelativePath).toBe("photo.psd");

    const updatedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.status).toBe("final_qc");
    expect(updatedOrder?.finalQcArrangedAt).toBeTruthy();
  });

  it("preserves the client subfolder when arranging nested files", async () => {
    const { order, finalDoneCat } = await setupCompletedOrder(["Batch A/photo.jpg"]);

    const result = await arrangeOrderToFinalDone(order.id, { mode: "execute" });
    expect(result.ok).toBe(true);
    expect(result.moved).toBe(1);

    await expect(fs.access(path.join(finalDoneCat, "Batch A", "photo.psd"))).resolves.toBeUndefined();
    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id } });
    expect(item?.finalQcRelativePath).toBe("Batch A/photo.psd");
  });

  it("is idempotent on a second run", async () => {
    const { order } = await setupCompletedOrder(["photo.jpg"]);
    const first = await arrangeOrderToFinalDone(order.id, { mode: "execute" });
    expect(first.moved).toBe(1);

    const second = await arrangeOrderToFinalDone(order.id, { mode: "execute" });
    expect(second.ok).toBe(true);
    expect(second.moved).toBe(0);
    expect(second.files).toHaveLength(0);
  });

  it("previews planned moves without touching disk in dry_run mode", async () => {
    const { order, dir, finalDoneCat } = await setupCompletedOrder(["Batch A/photo.jpg"]);

    const result = await arrangeOrderToFinalDone(order.id, { mode: "dry_run" });
    expect(result.ok).toBe(true);
    expect(result.moved).toBe(0);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.targetRelativePath).toBe("Batch A/photo.psd");

    // Source untouched, target not created.
    await expect(fs.access(path.join(dir, "_QC_Done", "Batch A", "photo.psd"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(finalDoneCat, "Batch A", "photo.psd"))).rejects.toThrow();
  });

  it("blocks arrangement when QC is not complete", async () => {
    const { order } = await setupCompletedOrder(["a.jpg", "b.jpg"], { completeAll: false });

    const preflight = await getQc2Preflight(order.id);
    expect(preflight.preflight?.ok).toBe(false);
    expect(preflight.preflight?.blockers.map((b) => b.code)).toContain("qc_not_complete");

    const result = await arrangeOrderToFinalDone(order.id, { mode: "execute" });
    expect(result.ok).toBe(false);
    expect(result.moved).toBe(0);
  });

  it("arranges identical basenames from different client subfolders", async () => {
    const { order, finalDoneCat } = await setupCompletedOrder(["Batch A/photo.jpg", "Batch B/photo.jpg"]);

    const result = await arrangeOrderToFinalDone(order.id, { mode: "execute" });
    expect(result.ok).toBe(true);
    expect(result.moved).toBe(2);

    await expect(fs.access(path.join(finalDoneCat, "Batch A", "photo.psd"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(finalDoneCat, "Batch B", "photo.psd"))).resolves.toBeUndefined();

    const items = await prisma.workflowItem.findMany({ where: { orderId: order.id } });
    expect(items.every((i) => i.hasFinalQc)).toBe(true);

    const updatedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.status).toBe("final_qc");
  });

  it("does not mark Final QC when a file sits in the wrong Final Done subfolder", async () => {
    const { order, finalDoneCat } = await setupCompletedOrder(["Batch A/photo.jpg"]);

    // Place the completed file in the wrong subfolder manually.
    const wrong = path.join(finalDoneCat, "Wrong Folder", "photo.psd");
    await fs.mkdir(path.dirname(wrong), { recursive: true });
    await fs.writeFile(wrong, "misplaced");

    await reconcileFinalDoneFromDisk(order.id);

    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id } });
    expect(item?.hasFinalQc).toBe(false);
  });

  it("promotes the main order to Final QC only after every category is arranged", async () => {
    const mainOrder = await prisma.mainOrder.create({
      data: {
        mainFolderName: `Main_${Date.now()}`,
        mainFolderPath: path.join(os.tmpdir(), `pt-main-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
        status: "not_started",
      },
    });
    cleanupMains.push(mainOrder.id);

    const catA = await setupCompletedOrder(["photo.jpg"], { mainOrderId: mainOrder.id });
    const catB = await setupCompletedOrder(["image.jpg"], { mainOrderId: mainOrder.id });

    await arrangeOrderToFinalDone(catA.order.id, { mode: "execute" });
    let main = await prisma.mainOrder.findUnique({ where: { id: mainOrder.id } });
    expect(main?.status).not.toBe("final_qc");

    await arrangeOrderToFinalDone(catB.order.id, { mode: "execute" });
    main = await prisma.mainOrder.findUnique({ where: { id: mainOrder.id } });
    expect(main?.status).toBe("final_qc");
  });
});
