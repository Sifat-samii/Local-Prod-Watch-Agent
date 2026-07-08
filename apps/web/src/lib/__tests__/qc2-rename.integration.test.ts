import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { registerOrderInventory } from "@/lib/state-engine";
import { recalculateOrderStatus } from "@/lib/workflow-reset";
import { reconcileFinalDoneFromDisk } from "@/lib/order-reconcile";
import { arrangeOrderToFinalDone } from "@/lib/qc2-arrange";
import { renameFinalDoneFiles } from "@/lib/qc2-rename";
import { getDeliveryDir } from "@/lib/qc2-delivery";

describe("qc2 rename integration", () => {
  let shiftId: string;
  const cleanupOrders: string[] = [];
  const cleanupDirs: string[] = [];

  beforeAll(async () => {
    const shift = await prisma.shift.findFirst();
    if (!shift) throw new Error("Run pnpm db:seed before integration tests");
    shiftId = shift.id;
  });

  afterEach(async () => {
    for (const orderId of cleanupOrders.splice(0)) {
      await prisma.qc2RenameLog.deleteMany({ where: { orderId } });
      await prisma.qc2ArrangeRun.deleteMany({ where: { orderId } });
      await prisma.fileInstance.deleteMany({ where: { workflowItem: { orderId } } });
      await prisma.fileEvent.deleteMany({ where: { orderId } });
      await prisma.fileFlag.deleteMany({ where: { orderId } });
      await prisma.workflowItem.deleteMany({ where: { orderId } });
      await prisma.orderAssignedDesigner.deleteMany({ where: { orderId } });
      await prisma.orderAssignedQc.deleteMany({ where: { orderId } });
      await prisma.order.delete({ where: { id: orderId } }).catch(() => {});
    }
    for (const dir of cleanupDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  /** Build an order with all files QC-Completed and physically arranged into Final Done. */
  async function setupArrangedOrder(inventoryFiles: string[]) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-qc2r-src-"));
    const finalRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pt-qc2r-final-"));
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
        folderName: `QC2R_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        folderPath: dir,
        avgEditMinutes: 15,
        status: "not_started",
        shiftId,
        finalDonePath: finalDoneCat,
      },
    });
    cleanupOrders.push(order.id);

    await registerOrderInventory(order.id, dir);

    const items = await prisma.workflowItem.findMany({ where: { orderId: order.id } });
    for (const item of items) {
      const editedName = `${item.baseName}.psd`;
      await prisma.workflowItem.update({
        where: { id: item.id },
        data: { status: "completed", completedFileName: editedName, completedAt: new Date(), qcName: "QC" },
      });
      const dirPart = getDeliveryDir(item.inventoryRelativePath);
      const qcDoneFile = path.join(dir, "_QC_Done", ...(dirPart ? dirPart.split("/") : []), editedName);
      await fs.mkdir(path.dirname(qcDoneFile), { recursive: true });
      await fs.writeFile(qcDoneFile, "qc-approved");
    }

    await recalculateOrderStatus(order.id);
    await arrangeOrderToFinalDone(order.id, { mode: "execute" });
    return { order, finalDoneCat };
  }

  it("renames a delivered file on disk and updates delivery fields", async () => {
    const { order, finalDoneCat } = await setupArrangedOrder(["Batch A/photo.jpg"]);

    const result = await renameFinalDoneFiles(
      order.id,
      [{ currentRelativePath: "Batch A/photo.psd", newFileName: "final_image.psd" }],
      { mode: "execute" }
    );

    expect(result.ok).toBe(true);
    expect(result.renamed).toBe(1);

    await expect(fs.access(path.join(finalDoneCat, "Batch A", "final_image.psd"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(finalDoneCat, "Batch A", "photo.psd"))).rejects.toThrow();

    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id } });
    expect(item?.finalQcFileName).toBe("final_image.psd");
    expect(item?.finalQcRelativePath).toBe("Batch A/final_image.psd");
    expect(item?.deliveryFileName).toBe("final_image.psd");
    // Identity key must not change so reconciliation stays intact.
    expect(item?.baseName).toBe("photo");
    expect(item?.hasFinalQc).toBe(true);

    const log = await prisma.qc2RenameLog.findFirst({ where: { orderId: order.id } });
    expect(log?.fromFileName).toBe("photo.psd");
    expect(log?.toFileName).toBe("final_image.psd");
  });

  it("preserves Final QC after rename even when reconcile runs again", async () => {
    const { order } = await setupArrangedOrder(["photo.jpg"]);

    await renameFinalDoneFiles(
      order.id,
      [{ currentRelativePath: "photo.psd", newFileName: "delivered.psd" }],
      { mode: "execute" }
    );

    // A later disk reconcile must not clear Final QC just because the basename
    // on disk changed.
    await reconcileFinalDoneFromDisk(order.id);
    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id } });
    expect(item?.hasFinalQc).toBe(true);
    expect(item?.finalQcRelativePath).toBe("delivered.psd");

    const refreshed = await prisma.order.findUnique({ where: { id: order.id } });
    expect(refreshed?.status).toBe("final_qc");
  });

  it("keeps the original extension when the new name omits one", async () => {
    const { order, finalDoneCat } = await setupArrangedOrder(["photo.jpg"]);

    const result = await renameFinalDoneFiles(
      order.id,
      [{ currentRelativePath: "photo.psd", newFileName: "renamed" }],
      { mode: "execute" }
    );
    expect(result.renamed).toBe(1);
    await expect(fs.access(path.join(finalDoneCat, "renamed.psd"))).resolves.toBeUndefined();
  });

  it("does not touch disk in dry_run mode", async () => {
    const { order, finalDoneCat } = await setupArrangedOrder(["photo.jpg"]);

    const result = await renameFinalDoneFiles(
      order.id,
      [{ currentRelativePath: "photo.psd", newFileName: "preview.psd" }],
      { mode: "dry_run" }
    );
    expect(result.ok).toBe(true);
    expect(result.renamed).toBe(0);
    expect(result.files[0]?.status).toBe("renamed");
    await expect(fs.access(path.join(finalDoneCat, "photo.psd"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(finalDoneCat, "preview.psd"))).rejects.toThrow();
  });

  it("rejects a rename that collides with an existing delivered file", async () => {
    const { order, finalDoneCat } = await setupArrangedOrder(["a.jpg", "b.jpg"]);

    const result = await renameFinalDoneFiles(
      order.id,
      [{ currentRelativePath: "a.psd", newFileName: "b.psd" }],
      { mode: "execute" }
    );
    expect(result.ok).toBe(false);
    expect(result.failed).toBe(1);
    expect(["target_name_conflict", "target_exists_on_disk"]).toContain(result.files[0]?.reason);
    // Both original files remain untouched.
    await expect(fs.access(path.join(finalDoneCat, "a.psd"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(finalDoneCat, "b.psd"))).resolves.toBeUndefined();
  });

  it("rejects an invalid file name without touching disk", async () => {
    const { order, finalDoneCat } = await setupArrangedOrder(["photo.jpg"]);

    const result = await renameFinalDoneFiles(
      order.id,
      [{ currentRelativePath: "photo.psd", newFileName: "bad:name.psd" }],
      { mode: "execute" }
    );
    expect(result.ok).toBe(false);
    expect(result.failed).toBe(1);
    await expect(fs.access(path.join(finalDoneCat, "photo.psd"))).resolves.toBeUndefined();
  });
});
