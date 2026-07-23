import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { routeAgentEvent } from "@/lib/event-router";
import { reconcileOrderFromDisk } from "@/lib/order-reconcile";
import { backfillMissingQcDurationSecondsForOrder } from "@/lib/workflow-transitions";
import { registerOrderInventory } from "@/lib/state-engine";
import { ensureDesignerFolders, ensureQcFolders } from "@/lib/designer-folders";
import { normalizeTargetKey } from "@/lib/client-target-times";
import { deleteTestOrderById } from "@/lib/__tests__/test-db-cleanup";
import type { AgentEventPayload } from "@production-tracker/shared-types";

describe("workflow integration", () => {
  let shiftId: string;
  const cleanup: Array<{ orderId: string; dir: string }> = [];
  const cleanupTargetClientKeys: string[] = [];

  beforeAll(async () => {
    const shift = await prisma.shift.findFirst();
    if (!shift) throw new Error("Run pnpm db:seed before integration tests");
    shiftId = shift.id;
  });

  afterEach(async () => {
    for (const { orderId, dir } of cleanup.splice(0)) {
      await deleteTestOrderById(orderId);
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
    if (cleanupTargetClientKeys.length > 0) {
      await prisma.clientCategoryTargetTime.deleteMany({
        where: { clientNameKey: { in: cleanupTargetClientKeys.splice(0) } },
      });
    }
  });

  async function setupOrder(
    rawFiles: string[],
    assigned: string[] = ["Abul Kalam_1474"],
    assignedQcs: string[] = []
  ) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-flow-"));
    for (const fileName of rawFiles) {
      const filePath = path.join(dir, fileName);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "raw-image-data");
    }

    const order = await prisma.order.create({
      data: {
        folderName: `Test_${Date.now()}`,
        folderPath: dir,
        avgEditMinutes: 15,
        status: "not_started",
        shiftId,
        assignedDesigners: { create: assigned.map((designerName) => ({ designerName, shiftId })) },
        assignedQcs:
          assignedQcs.length > 0
            ? { create: assignedQcs.map((qcName) => ({ qcName, shiftId })) }
            : undefined,
      },
    });

    await registerOrderInventory(order.id, dir);
    cleanup.push({ orderId: order.id, dir });
    return { order, dir };
  }

  it("applies the selected order category target time to root inventory files", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-target-"));
    await fs.writeFile(path.join(dir, "photo.jpg"), "raw-image-data");

    const clientName = `Target Client ${Date.now()}`;
    const imageCategory = "Product Retouch";
    cleanupTargetClientKeys.push(normalizeTargetKey(clientName));

    await prisma.clientCategoryTargetTime.create({
      data: {
        clientName,
        imageCategory,
        clientNameKey: normalizeTargetKey(clientName),
        imageCategoryKey: normalizeTargetKey(imageCategory),
        targetMinutesPerImage: 8,
      },
    });

    const order = await prisma.order.create({
      data: {
        folderName: `Target_${Date.now()}`,
        folderPath: dir,
        clientName,
        imageCategory,
        avgEditMinutes: 8,
        status: "not_started",
        shiftId,
      },
    });
    cleanup.push({ orderId: order.id, dir });

    await registerOrderInventory(order.id, dir);

    const registered = await prisma.workflowItem.findFirst({
      where: { orderId: order.id, baseName: "photo" },
    });

    expect(registered?.imageCategory).toBe(imageCategory);
    expect(registered?.targetEditMinutes).toBe(8);
  });

  function agentEvent(
    orderId: string,
    orderPath: string,
    partial: Partial<AgentEventPayload> & Pick<AgentEventPayload, "eventType">
  ): AgentEventPayload {
    return {
      orderId,
      orderPath,
      filePath: partial.filePath ?? orderPath,
      fileName: partial.fileName ?? "x.jpg",
      occurredAt: new Date().toISOString(),
      ...partial,
    };
  }

  async function item(orderId: string, baseName = "photo", inventoryRelativePath?: string) {
    if (inventoryRelativePath) {
      return prisma.workflowItem.findUnique({
        where: { orderId_inventoryRelativePath: { orderId, inventoryRelativePath } },
      });
    }
    return prisma.workflowItem.findFirst({
      where: { orderId, baseName },
    });
  }

  async function startDesignerInProgress(
    orderId: string,
    dir: string,
    options?: { fileName?: string; designer?: string; designerRelativePath?: string }
  ) {
    const designer = options?.designer ?? "Abul Kalam_1474";
    const fileName = options?.fileName ?? "photo.psd";
    await ensureDesignerFolders(dir, [designer]);
    const designerFile = options?.designerRelativePath
      ? path.join(dir, designer, options.designerRelativePath)
      : path.join(dir, designer, fileName);
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await routeAgentEvent(
      agentEvent(orderId, dir, { eventType: "file_created", filePath: designerFile, fileName })
    );
    return { designer, fileName, designerFile };
  }

  async function startNeedQc(orderId: string, dir: string, options?: { fileName?: string }) {
    const fileName = options?.fileName ?? "photo.psd";
    const needQcFile = path.join(dir, "_Need_QC", fileName);
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await startDesignerInProgress(orderId, dir, { fileName });
    await fs.writeFile(needQcFile, "edited");
    await routeAgentEvent(
      agentEvent(orderId, dir, { eventType: "file_created", filePath: needQcFile, fileName })
    );
    return { fileName, needQcFile };
  }

  it("designer folder entry sets In Progress", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    await fs.writeFile(designerFile, "edited");

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const updated = await item(order.id);
    expect(updated?.status).toBe("in_progress");
    expect(updated?.inProgressAt).toBeTruthy();
    expect(updated?.designerName).toBe("Abul Kalam_1474");
  });

  it("duplicate designer detection does not reset In Progress start time", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const { designerFile } = await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    const evt = agentEvent(order.id, dir, {
      eventType: "file_created",
      filePath: designerFile,
      fileName: "photo.psd",
    });

    await routeAgentEvent(evt);
    const first = await item(order.id);
    await routeAgentEvent(evt);
    const second = await item(order.id);

    expect(second?.status).toBe("in_progress");
    expect(second?.inProgressAt?.getTime()).toBe(first?.inProgressAt?.getTime());
    await expect(prisma.fileInstance.count({ where: { workflowItemId: first!.id } })).resolves.toBe(1);
  });

  it("Need QC paste accepts an In Progress designer file", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(needQcFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("need_qc");
    expect(updated?.needQcAt).toBeTruthy();
    expect(updated?.editDurationSeconds).not.toBeNull();
  });

  it("files anywhere under _Need_QC get Need QC status", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Abul Kalam_1474", "Md Asif Babu_1473"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.tif");
    const nestedNeedQcFile = path.join(dir, "_Need_QC", "Batch A", "photo.tif");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.mkdir(path.dirname(nestedNeedQcFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(nestedNeedQcFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.tif" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: nestedNeedQcFile, fileName: "photo.tif" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("need_qc");
    expect(updated?.rawFileName).toBe("photo.tif");
  });

  it("same basename with a new image extension updates the visible filename without duplicating the item", async () => {
    const { order, dir } = await setupOrder(["test_image1.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "test_image1.tif");
    const needQcFile = path.join(dir, "_Need_QC", "test_image1.tif");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(needQcFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "test_image1.tif" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "test_image1.tif" }));

    const updated = await item(order.id, "test_image1");
    expect(updated?.status).toBe("need_qc");
    expect(updated?.rawFileName).toBe("test_image1.tif");
    expect(updated?.extension).toBe("tif");
    await expect(prisma.workflowItem.count({ where: { orderId: order.id, baseName: "test_image1" } })).resolves.toBe(1);
  });

  it("ignores new root images after registration", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const extraFile = path.join(dir, "extra.jpg");
    await fs.writeFile(extraFile, "raw-image-data");

    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: extraFile, fileName: "extra.jpg" }));

    const extra = await item(order.id, "extra");
    expect(extra).toBeNull();
    const updatedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.totalImageCount).toBe(1);
  });

  it("Not Started files moved to Need QC keep Not Started", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.writeFile(needQcFile, "edited");

    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("not_started");

    const rootFile = path.join(dir, "photo.jpg");
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: rootFile, fileName: "photo.jpg" }));
    const backAtRoot = await item(order.id);
    expect(backAtRoot?.status).toBe("not_started");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });

    const recovered = await item(order.id);
    expect(recovered?.status).toBe("in_progress");
  });

  it("_QC_Done completes an In Progress file", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const wrongFile = path.join(dir, "_QC_Done", "photo.psd");
    await fs.mkdir(path.dirname(wrongFile), { recursive: true });

    const { designerFile } = await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await fs.rename(designerFile, wrongFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: designerFile,
        toPath: wrongFile,
        filePath: wrongFile,
        fileName: "photo.psd",
      })
    );

    const completed = await item(order.id);
    expect(completed?.status).toBe("completed");
    expect(completed?.completedFileName).toBe("photo.psd");
  });

  it("_QC_Done completes a Need QC file", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const { fileName, needQcFile } = await startNeedQc(order.id, dir);
    const wrongFile = path.join(dir, "_QC_Done", fileName);
    await fs.mkdir(path.dirname(wrongFile), { recursive: true });
    await fs.rename(needQcFile, wrongFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: needQcFile,
        toPath: wrongFile,
        filePath: wrongFile,
        fileName,
      })
    );

    const completed = await item(order.id);
    expect(completed?.status).toBe("completed");
    expect(completed?.completedFileName).toBe(fileName);
  });

  it("reconciliation completes a Need QC file found in _QC_Done", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const { fileName, needQcFile } = await startNeedQc(order.id, dir);
    const wrongFile = path.join(dir, "_QC_Done", fileName);
    await fs.mkdir(path.dirname(wrongFile), { recursive: true });
    await fs.rename(needQcFile, wrongFile);

    const { reconcileOrderFromDisk } = await import("../order-reconcile");
    await reconcileOrderFromDisk(order.id, dir);

    const completed = await item(order.id);
    expect(completed?.status).toBe("completed");
    expect(completed?.completedFileName).toBe(fileName);
  });

  it("Need QC in _Need_Correction stays Need QC when moved back to _Need_QC", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const { fileName, needQcFile } = await startNeedQc(order.id, dir);
    const correctionFile = path.join(dir, "_Need_Correction", fileName);
    await fs.mkdir(path.dirname(correctionFile), { recursive: true });
    await fs.rename(needQcFile, correctionFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: needQcFile,
        toPath: correctionFile,
        filePath: correctionFile,
        fileName,
      })
    );

    const wrong = await item(order.id);
    expect(wrong?.status).toBe("need_qc");

    await fs.rename(correctionFile, needQcFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: correctionFile,
        toPath: needQcFile,
        filePath: needQcFile,
        fileName,
      })
    );

    const recovered = await item(order.id);
    expect(recovered?.status).toBe("need_qc");
  });

  it("reconciliation updates root file metadata for not_started items", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const rootFile = path.join(dir, "photo.psd");

    await fs.rm(path.join(dir, "photo.jpg"));
    await fs.writeFile(rootFile, "raw-image-data");

    await reconcileOrderFromDisk(order.id, dir);

    const recovered = await item(order.id);
    expect(recovered?.status).toBe("not_started");
    expect(recovered?.rawFileName).toBe("photo.psd");
  });

  it("QC folder paste renames old In QC behavior to QC In Progress", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.mkdir(path.dirname(qcFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(needQcFile, "edited");
    await fs.writeFile(qcFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("qc_in_progress");
    expect(updated?.qcName).toBe("_CH_Md. Saydul Islam_1060_QC");
    expect(updated?.inQcAt).toBeTruthy();
    expect(updated?.qcInProgressAt?.getTime()).toBe(updated?.inQcAt?.getTime());

  });

  it("Need QC file moved to nested QC folder is accepted even if delete event arrives first", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.mkdir(path.dirname(qcFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(needQcFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_deleted", filePath: needQcFile, fileName: "photo.psd" }));
    await fs.writeFile(qcFile, "edited");
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("qc_in_progress");
    expect(updated?.qcName).toBe("_CH_Md. Saydul Islam_1060_QC");
  });

  it("manual QC folder creation is registered on the running order", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const qcDir = path.join(dir, "_Need_QC", "_CH_md. saydul islam_1060_QC");
    await fs.mkdir(qcDir, { recursive: true });

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "folder_created",
        filePath: qcDir,
        fileName: "_CH_md. saydul islam_1060_QC",
        folderName: "_CH_md. saydul islam_1060_QC",
      })
    );

    const folder = await prisma.workflowFolder.findFirst({
      where: { orderId: order.id, folderName: "_CH_md. saydul islam_1060_QC", folderType: "qc" },
    });
    expect(folder).toBeTruthy();

    const assigned = await prisma.orderAssignedQc.findFirst({
      where: { orderId: order.id, qcName: "_CH_md. saydul islam_1060_QC" },
    });
    expect(assigned).toBeTruthy();
  });

  it("Need Correction accepts only a QC In Progress file", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const correctionFile = path.join(dir, "_Need_Correction", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile, correctionFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    const result = await routeAgentEvent(
      agentEvent(order.id, dir, { eventType: "file_created", filePath: correctionFile, fileName: "photo.psd" })
    );

    expect(result.refreshTier).toBe("deferred");
    const updated = await item(order.id);
    expect(updated?.status).toBe("need_correction");

    const instance = await prisma.fileInstance.findFirst({
      where: { workflowItemId: updated!.id, folderType: "need_correction" },
    });
    expect(instance?.statusAtDetect).toBe("need_correction");

    const event = await prisma.fileEvent.findFirst({
      where: { workflowItemId: updated!.id, eventType: "need_correction" },
    });
    expect(event).toBeTruthy();
    const correction = await prisma.correctionLog.findFirst({
      where: { workflowItemId: updated!.id },
    });
    expect(correction?.correctionNumber).toBe(1);
    const flag = await prisma.fileFlag.findFirst({
      where: { workflowItemId: updated!.id, flagType: "correction" },
    });
    expect(flag?.details).toBe("correction x 1");
  });

  it("Need Correction from nested QC folder promotes qc_in_progress via inventory path", async () => {
    const { order, dir } = await setupOrder(["ProductFolder/photo.jpg"]);
    const needQcFile = path.join(dir, "_Need_QC", "ProductFolder", "photo.psd");
    const qcFile = path.join(
      dir,
      "_Need_QC",
      "_CH_Md. Saydul Islam_1060_QC",
      "ProductFolder",
      "photo.psd"
    );
    const correctionFile = path.join(dir, "_Need_Correction", "ProductFolder", "photo.psd");
    for (const filePath of [needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);

    await startDesignerInProgress(order.id, dir, {
      fileName: "photo.psd",
      designerRelativePath: "ProductFolder/photo.psd",
    });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));

    const before = await item(order.id, "photo", "ProductFolder/photo.jpg");
    expect(before?.status).toBe("qc_in_progress");

    await fs.mkdir(path.dirname(correctionFile), { recursive: true });
    await fs.rename(qcFile, correctionFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: qcFile,
        toPath: correctionFile,
        filePath: correctionFile,
        fileName: "photo.psd",
      })
    );

    const updated = await item(order.id, "photo", "ProductFolder/photo.jpg");
    expect(updated?.status).toBe("need_correction");
  });

  it("Need Correction pickup moves to In Progress in designer folder", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const correctionFile = path.join(dir, "_Need_Correction", "photo.psd");
    for (const filePath of [needQcFile, qcFile, correctionFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: correctionFile, fileName: "photo.psd" }));

    await fs.rename(correctionFile, designerFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: correctionFile,
        toPath: designerFile,
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const updated = await item(order.id);
    expect(updated?.status).toBe("in_progress");
    expect(updated?.inProgressAt).toBeTruthy();
    expect(updated?.designerName).toBe("Abul Kalam_1474");
    const correction = await prisma.correctionLog.findFirst({ where: { workflowItemId: updated!.id } });
    expect(correction?.reclaimedByDesigner).toBe("Abul Kalam_1474");
    expect(correction?.reclaimedAt).toBeTruthy();
    expect(correction?.correctionFolderDurationSeconds).not.toBeNull();
    expect(correction?.correctionDurationSeconds).toBeNull();
  });

  it("Need Correction pickup works in nested designer subfolder", async () => {
    const { order, dir } = await setupOrder(["ProductFolder/photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "ProductFolder", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const correctionFile = path.join(dir, "_Need_Correction", "photo.psd");
    for (const filePath of [needQcFile, qcFile, correctionFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);

    await startDesignerInProgress(order.id, dir, {
      fileName: "photo.psd",
      designerRelativePath: "ProductFolder/photo.psd",
    });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: correctionFile, fileName: "photo.psd" }));

    const staleDesignerFile = path.join(dir, "Abul Kalam_1474", "ProductFolder", "photo.psd");
    await fs.unlink(staleDesignerFile).catch(() => {});

    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.rename(correctionFile, designerFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: correctionFile,
        toPath: designerFile,
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const updated = await item(order.id, "photo", "ProductFolder/photo.jpg");
    expect(updated?.status).toBe("in_progress");
    expect(updated?.designerName).toBe("Abul Kalam_1474");
  });

  it("Need Correction stays need_correction while a correction copy remains on disk", async () => {
    const { order, dir } = await setupOrder(["ProductFolder/photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "ProductFolder", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const correctionFile = path.join(dir, "_Need_Correction", "photo.psd");
    for (const filePath of [needQcFile, qcFile, correctionFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);

    await startDesignerInProgress(order.id, dir, {
      fileName: "photo.psd",
      designerRelativePath: "ProductFolder/photo.psd",
    });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: correctionFile, fileName: "photo.psd" }));

    let updated = await item(order.id, "photo", "ProductFolder/photo.jpg");
    expect(updated?.status).toBe("need_correction");

    const staleDesignerFile = path.join(dir, "Abul Kalam_1474", "ProductFolder", "photo.psd");
    await fs.unlink(staleDesignerFile).catch(() => {});

    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.copyFile(correctionFile, designerFile);
    await reconcileOrderFromDisk(order.id, dir);

    updated = await item(order.id, "photo", "ProductFolder/photo.jpg");
    expect(updated?.status).toBe("need_correction");
  });

  it("Need Correction pickup returns to Need QC via normal In Progress submit", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const correctionFile = path.join(dir, "_Need_Correction", "photo.psd");
    const submittedFile = path.join(dir, "_Need_QC", "photo.tif");
    for (const filePath of [needQcFile, qcFile, correctionFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: correctionFile, fileName: "photo.psd" }));
    await fs.rename(correctionFile, designerFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: correctionFile,
        toPath: designerFile,
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    await fs.writeFile(submittedFile, "edited");
    await routeAgentEvent(
      agentEvent(order.id, dir, { eventType: "file_created", filePath: submittedFile, fileName: "photo.tif" })
    );

    const updated = await item(order.id);
    expect(updated?.status).toBe("need_qc");
    expect(updated?.needQcFileName).toBe("photo.tif");
    const correction = await prisma.correctionLog.findFirst({ where: { workflowItemId: updated!.id } });
    expect(correction?.correctionDurationSeconds).not.toBeNull();
  });

  it("Need Correction does not update a file that is not QC In Progress", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const correctionFile = path.join(dir, "_Need_Correction", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.mkdir(path.dirname(correctionFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(correctionFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: correctionFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("in_progress");
  });

  it("_QC_Done completes QC In Progress file and marks the category QC Done", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile, readyFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: readyFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("completed");
    expect(updated?.completedAt).toBeTruthy();
    expect(updated?.qcDurationSeconds).not.toBeNull();

    const updatedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.status).toBe("qc_done");
  });

  it("same employee as designer and QC can complete the full path", async () => {
    const designer = "Abul Kalam_1474";
    const qcLabel = "Abul Kalam_1474_QC";
    const qcFolder = "_CH_Abul Kalam_1474_QC";
    const { order, dir } = await setupOrder(["photo.jpg"], [designer], [qcLabel]);
    await ensureDesignerFolders(dir, [designer]);
    await ensureQcFolders(dir, [qcLabel]);

    const designerFile = path.join(dir, designer, "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", qcFolder, "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");

    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );
    expect((await item(order.id))?.status).toBe("in_progress");
    expect((await item(order.id))?.designerName).toBe(designer);

    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.rename(designerFile, needQcFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: designerFile,
        toPath: needQcFile,
        filePath: needQcFile,
        fileName: "photo.psd",
      })
    );
    expect((await item(order.id))?.status).toBe("need_qc");

    await fs.mkdir(path.dirname(qcFile), { recursive: true });
    await fs.rename(needQcFile, qcFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: needQcFile,
        toPath: qcFile,
        filePath: qcFile,
        fileName: "photo.psd",
      })
    );
    const inQc = await item(order.id);
    expect(inQc?.status).toBe("qc_in_progress");
    expect(inQc?.qcName).toBe(qcFolder);
    expect(inQc?.designerName).toBe(designer);

    await fs.mkdir(path.dirname(readyFile), { recursive: true });
    await fs.rename(qcFile, readyFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: qcFile,
        toPath: readyFile,
        filePath: readyFile,
        fileName: "photo.psd",
      })
    );
    const completed = await item(order.id);
    expect(completed?.status).toBe("completed");
    expect(completed?.designerName).toBe(designer);
    expect(completed?.qcName).toBe(qcFolder);
    expect(completed?.completedAt).toBeTruthy();

    const updatedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.status).toBe("qc_done");
  });

  it("_QC_Done copy completes QC In Progress even when the QC folder file remains", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const qcFolder = "_CH_Md. Saydul Islam_1060_QC";
    const qcFile = path.join(dir, "_Need_QC", qcFolder, "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    await fs.mkdir(path.dirname(qcFile), { recursive: true });
    await fs.mkdir(path.dirname(readyFile), { recursive: true });
    await fs.writeFile(qcFile, "qc-source-copy");

    const existing = await item(order.id);
    await prisma.workflowItem.update({
      where: { id: existing!.id },
      data: {
        status: "qc_in_progress",
        designerName: null,
        qcName: qcFolder,
        needQcFileName: "photo.psd",
        inQcAt: new Date("2026-07-06T10:00:00.000Z"),
        qcInProgressAt: new Date("2026-07-06T10:00:00.000Z"),
      },
    });
    await prisma.fileInstance.create({
      data: {
        workflowItemId: existing!.id,
        fileName: "photo.psd",
        relativePath: `_Need_QC/${qcFolder}/photo.psd`,
        folderType: "qc",
        statusAtDetect: "qc_in_progress",
        qcName: qcFolder,
        detectedAt: new Date("2026-07-06T10:00:00.000Z"),
      },
    });

    await fs.writeFile(readyFile, "qc-done-copy");
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: readyFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("completed");
    expect(updated?.completedFileName).toBe("photo.psd");
    expect(updated?.completedAt).toBeTruthy();
    await expect(fs.access(qcFile)).resolves.toBeUndefined();
  });

  it("_QC_Done completes the QC In Progress item whose QC folder file has the same basename", async () => {
    const { order, dir } = await setupOrder(["Batch A/photo.jpg", "Batch B/photo.jpg"]);
    const qcFolder = "_CH_Md. Saydul Islam_1060_QC";
    const qcFile = path.join(dir, "_Need_QC", qcFolder, "Batch A", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.tif");
    await fs.mkdir(path.dirname(qcFile), { recursive: true });
    await fs.mkdir(path.dirname(readyFile), { recursive: true });
    await fs.writeFile(qcFile, "qc-source-copy");

    const itemA = await item(order.id, "photo", "Batch A/photo.jpg");
    const itemB = await item(order.id, "photo", "Batch B/photo.jpg");
    await prisma.workflowItem.update({
      where: { id: itemA!.id },
      data: {
        status: "qc_in_progress",
        designerName: null,
        qcName: qcFolder,
        needQcFileName: "photo.psd",
        inQcAt: new Date("2026-07-06T10:00:00.000Z"),
        qcInProgressAt: new Date("2026-07-06T10:00:00.000Z"),
      },
    });
    await prisma.workflowItem.update({
      where: { id: itemB!.id },
      data: {
        status: "qc_in_progress",
        designerName: null,
        qcName: qcFolder,
        needQcFileName: null,
        inQcAt: new Date("2026-07-06T10:00:00.000Z"),
        qcInProgressAt: new Date("2026-07-06T10:00:00.000Z"),
      },
    });
    await prisma.fileInstance.create({
      data: {
        workflowItemId: itemA!.id,
        fileName: "photo.psd",
        relativePath: `_Need_QC/${qcFolder}/Batch A/photo.psd`,
        folderType: "qc",
        statusAtDetect: "qc_in_progress",
        qcName: qcFolder,
        detectedAt: new Date("2026-07-06T10:00:00.000Z"),
      },
    });

    await fs.writeFile(readyFile, "qc-done-copy");
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: readyFile, fileName: "photo.tif" }));

    const updatedA = await item(order.id, "photo", "Batch A/photo.jpg");
    const updatedB = await item(order.id, "photo", "Batch B/photo.jpg");
    expect(updatedA?.status).toBe("completed");
    expect(updatedA?.completedFileName).toBe("photo.tif");
    expect(updatedB?.status).toBe("qc_in_progress");
  });

  it("reconciliation captures QC1 duration when a QC In Progress file lands in _QC_Done", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    expect((await item(order.id))?.status).toBe("qc_in_progress");

    // Simulate a completion picked up only by disk reconciliation (no _QC_Done event).
    await fs.mkdir(path.dirname(readyFile), { recursive: true });
    await fs.rename(qcFile, readyFile);
    await reconcileOrderFromDisk(order.id, dir);

    const updated = await item(order.id);
    expect(updated?.status).toBe("completed");
    expect(updated?.completedAt).toBeTruthy();
    expect(updated?.qcDurationSeconds).not.toBeNull();
  });

  it("backfills qcDurationSeconds from QC In Progress and Completed timestamps", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile, readyFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: readyFile, fileName: "photo.psd" }));

    const workflowItem = await item(order.id);
    expect(workflowItem?.status).toBe("completed");

    const qcStart = new Date("2026-07-06T10:00:00.000Z");
    const qcEnd = new Date("2026-07-06T10:22:00.000Z");
    await prisma.workflowItem.update({
      where: { id: workflowItem!.id },
      data: {
        qcInProgressAt: qcStart,
        completedAt: qcEnd,
        qcDurationSeconds: null,
      },
    });

    const backfilled = await backfillMissingQcDurationSecondsForOrder(order.id);
    expect(backfilled).toBe(1);

    const restored = await item(order.id);
    expect(restored?.qcDurationSeconds).toBe(22 * 60);
  });

  it("QC folder delete followed by _QC_Done create completes without qc_revert (split move)", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));

    expect((await item(order.id))?.status).toBe("qc_in_progress");

    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_deleted", filePath: qcFile, fileName: "photo.psd" }));
    await fs.mkdir(path.dirname(readyFile), { recursive: true });
    await fs.writeFile(readyFile, "edited");
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: readyFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("completed");
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: updated!.id, flagType: "qc_revert" } })).toBeNull();
  });

  it("reconciliation recovers need_qc + qc_revert items when file is in _QC_Done", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await fs.rename(qcFile, needQcFile);
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_moved", fromPath: qcFile, toPath: needQcFile, filePath: needQcFile, fileName: "photo.psd" }));

    const reverted = await item(order.id);
    expect(reverted?.status).toBe("need_qc");

    await fs.mkdir(path.dirname(readyFile), { recursive: true });
    await fs.rename(needQcFile, readyFile);
    await reconcileOrderFromDisk(order.id, dir);

    const recovered = await item(order.id);
    expect(recovered?.status).toBe("completed");
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: recovered!.id, flagType: "qc_revert" } })).toBeNull();
  });

  it("reconciliation promotes completed files found in _Final Done to Final QC", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const finalRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pt-final-"));
    const finalOrderPath = path.join(finalRoot, order.folderName);

    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    const finalFile = path.join(finalOrderPath, "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile, readyFile, finalFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await prisma.order.update({ where: { id: order.id }, data: { finalDonePath: finalOrderPath } });
    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: readyFile, fileName: "photo.psd" }));

    await reconcileOrderFromDisk(order.id, dir);

    const updated = await item(order.id);
    expect(updated?.status).toBe("completed");
    expect(updated?.hasFinalQc).toBe(true);
    expect(updated?.finalQcRelativePath).toBe("photo.psd");
    const updatedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.status).toBe("final_qc");
    await fs.rm(finalRoot, { recursive: true, force: true });
  });

  it("scoped final_done reconciliation sets hasFinalQc via the fast path", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const finalRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pt-final-scoped-"));
    const finalOrderPath = path.join(finalRoot, order.folderName);

    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const readyFile = path.join(dir, "_QC_Done", "photo.psd");
    const finalFile = path.join(finalOrderPath, "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile, readyFile, finalFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await prisma.order.update({ where: { id: order.id }, data: { finalDonePath: finalOrderPath } });
    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: readyFile, fileName: "photo.psd" }));

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "reconciliation",
        filePath: finalOrderPath,
        fileName: "final_done",
        reconcileScope: "final_done",
      })
    );

    const updated = await item(order.id);
    expect(updated?.status).toBe("completed");
    expect(updated?.hasFinalQc).toBe(true);
    await fs.rm(finalRoot, { recursive: true, force: true });
  });

  it("QC In Progress can revert back to Need QC with a QC Revert log", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_moved", fromPath: qcFile, toPath: needQcFile, filePath: needQcFile, fileName: "photo.psd" }));

    const updated = await item(order.id);
    expect(updated?.status).toBe("need_qc");
    const log = await prisma.fileRevertLog.findFirst({ where: { workflowItemId: updated!.id, revertType: "qc" } });
    expect(log).toBeTruthy();
    const flag = await prisma.fileFlag.findFirst({ where: { workflowItemId: updated!.id, flagType: "qc_revert" } });
    expect(flag).toBeTruthy();

    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_moved", fromPath: needQcFile, toPath: qcFile, filePath: qcFile, fileName: "photo.psd" }));

    const reclaimed = await item(order.id);
    expect(reclaimed?.status).toBe("qc_in_progress");
    const clearedFlag = await prisma.fileFlag.findFirst({ where: { workflowItemId: reclaimed!.id, flagType: "qc_revert" } });
    expect(clearedFlag).toBeNull();
    const reclaimedLog = await prisma.fileRevertLog.findFirst({ where: { workflowItemId: reclaimed!.id, revertType: "qc" } });
    expect(reclaimedLog?.reclaimedBy).toBe("_CH_Md. Saydul Islam_1060_QC");
    expect(reclaimedLog?.reclaimedAt).toBeTruthy();
    expect(reclaimedLog?.revertDurationSeconds).not.toBeNull();
  });

  it("a QC-reverted file becomes In Progress when a designer picks it up", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Abul Kalam_1474", "Md Asif Babu_1473"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_moved", fromPath: qcFile, toPath: needQcFile, filePath: needQcFile, fileName: "photo.psd" }));

    const reverted = await item(order.id);
    expect(reverted?.status).toBe("need_qc");
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: reverted!.id, flagType: "qc_revert" } })).toBeTruthy();

    const otherDesigner = "Md Asif Babu_1473";
    const pickupFile = path.join(dir, otherDesigner, "photo.psd");
    await fs.mkdir(path.dirname(pickupFile), { recursive: true });
    await fs.rename(needQcFile, pickupFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: needQcFile,
        toPath: pickupFile,
        filePath: pickupFile,
        fileName: "photo.psd",
      })
    );

    const pickedUp = await item(order.id);
    expect(pickedUp?.status).toBe("in_progress");
    expect(pickedUp?.designerName).toBe(otherDesigner);
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: pickedUp!.id, flagType: "qc_revert" } })).toBeNull();
    const reclaimedLog = await prisma.fileRevertLog.findFirst({ where: { workflowItemId: pickedUp!.id, revertType: "qc" } });
    expect(reclaimedLog?.reclaimedBy).toBe(otherDesigner);
    expect(reclaimedLog?.reclaimedAt).toBeTruthy();
  });

  it("QC In Progress can revert into a nested Need QC subfolder and clears QC Revert when QC reclaims it", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    const nestedNeedQcFile = path.join(dir, "_Need_QC", "Queue", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }
    await fs.mkdir(path.dirname(nestedNeedQcFile), { recursive: true });

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await fs.rename(qcFile, nestedNeedQcFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: qcFile,
        toPath: nestedNeedQcFile,
        filePath: nestedNeedQcFile,
        fileName: "photo.psd",
      })
    );

    const reverted = await item(order.id);
    expect(reverted?.status).toBe("need_qc");
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: reverted!.id, flagType: "qc_revert" } })).toBeTruthy();

    await fs.rename(nestedNeedQcFile, qcFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: nestedNeedQcFile,
        toPath: qcFile,
        filePath: qcFile,
        fileName: "photo.psd",
      })
    );

    const reclaimed = await item(order.id);
    expect(reclaimed?.status).toBe("qc_in_progress");
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: reclaimed!.id, flagType: "qc_revert" } })).toBeNull();
  });

  it("reconciliation clears QC Revert and updates the log when QC reclaims the file", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "photo.psd");
    for (const filePath of [designerFile, needQcFile, qcFile]) {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, "edited");
    }

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: qcFile, fileName: "photo.psd" }));
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_moved", fromPath: qcFile, toPath: needQcFile, filePath: needQcFile, fileName: "photo.psd" }));

    const reverted = await item(order.id);
    expect(reverted?.status).toBe("need_qc");
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: reverted!.id, flagType: "qc_revert" } })).toBeTruthy();

    await reconcileOrderFromDisk(order.id, dir);

    const reclaimed = await item(order.id);
    expect(reclaimed?.status).toBe("qc_in_progress");
    expect(await prisma.fileFlag.findFirst({ where: { workflowItemId: reclaimed!.id, flagType: "qc_revert" } })).toBeNull();
    const log = await prisma.fileRevertLog.findFirst({ where: { workflowItemId: reclaimed!.id, revertType: "qc" } });
    expect(log?.reclaimedBy).toBe("_CH_Md. Saydul Islam_1060_QC");
    expect(log?.reclaimedAt).toBeTruthy();
  });

  it("designer revert log records reclaim when another designer picks up the file", async () => {
    const { order, dir } = await setupOrder(["photo.psd"], ["Abul Kalam_1474", "Md Asif Babu_1473"]);
    const { designerFile } = await startDesignerInProgress(order.id, dir, {
      fileName: "photo.psd",
      designer: "Abul Kalam_1474",
    });
    const rootFile = path.join(dir, "photo.psd");
    await fs.rename(designerFile, rootFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: designerFile,
        toPath: rootFile,
        filePath: rootFile,
        fileName: "photo.psd",
      })
    );

    const reverted = await item(order.id);
    expect(reverted?.status).toBe("not_started");
    expect(reverted?.isReverted).toBe(true);
    const revertLog = await prisma.fileRevertLog.findFirst({
      where: { workflowItemId: reverted!.id, revertType: "designer" },
    });
    expect(revertLog).toBeTruthy();
    expect(revertLog?.reclaimedAt).toBeNull();

    const otherDesigner = "Md Asif Babu_1473";
    await ensureDesignerFolders(dir, [otherDesigner]);
    const pickupFile = path.join(dir, otherDesigner, "photo.psd");
    await fs.mkdir(path.dirname(pickupFile), { recursive: true });
    await fs.rename(rootFile, pickupFile);
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        fromPath: rootFile,
        toPath: pickupFile,
        filePath: pickupFile,
        fileName: "photo.psd",
      })
    );

    const reclaimed = await item(order.id);
    expect(reclaimed?.status).toBe("in_progress");
    expect(reclaimed?.designerName).toBe(otherDesigner);
    expect(reclaimed?.isReverted).toBe(false);
    const reclaimedLog = await prisma.fileRevertLog.findFirst({
      where: { workflowItemId: reclaimed!.id, revertType: "designer" },
    });
    expect(reclaimedLog?.reclaimedBy).toBe(otherDesigner);
    expect(reclaimedLog?.reclaimedAt).toBeTruthy();
    expect(reclaimedLog?.revertDurationSeconds).not.toBeNull();
  });

  it("reconciliation only promotes to QC In Progress from Need QC", async () => {
    const { order, dir } = await setupOrder(["photo.jpg", "retouch.jpg"], ["Abul Kalam_1474", "Md Asif Babu_1473"]);
    const needQcFile = path.join(dir, "_Need_QC", "retouch.psd");
    const qcFile = path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC", "retouch.psd");
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.mkdir(path.dirname(qcFile), { recursive: true });
    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    await fs.writeFile(needQcFile, "edited");
    await fs.writeFile(qcFile, "edited");
    const retouchItem = await item(order.id, "retouch");
    await prisma.workflowItem.update({
      where: { id: retouchItem!.id },
      data: {
        status: "need_qc",
        designerName: "Md Asif Babu_1473",
        inProgressAt: new Date(),
        needQcAt: new Date(),
        needQcFileName: "retouch.psd",
      },
    });

    await reconcileOrderFromDisk(order.id, dir);

    expect((await item(order.id, "photo"))?.status).toBe("in_progress");
    expect((await item(order.id, "retouch"))?.status).toBe("qc_in_progress");
  });

  it("reconciliation keeps Need QC for files in nested _Need_QC subfolders", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Abul Kalam_1474", "Md Asif Babu_1473"]);
    const nestedNeedQcFile = path.join(dir, "_Need_QC", "Incoming", "photo.tif");
    await fs.mkdir(path.dirname(nestedNeedQcFile), { recursive: true });
    await fs.writeFile(nestedNeedQcFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.tif" });
    await routeAgentEvent(agentEvent(order.id, dir, { eventType: "file_created", filePath: nestedNeedQcFile, fileName: "photo.tif" }));

    await reconcileOrderFromDisk(order.id, dir);

    const after = await item(order.id);
    expect(after?.status).toBe("need_qc");
  });

  it("duplicate Need QC paste events create only one file instance", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerFile = path.join(dir, "Abul Kalam_1474", "photo.psd");
    const needQcFile = path.join(dir, "_Need_QC", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.mkdir(path.dirname(needQcFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(needQcFile, "edited");

    await startDesignerInProgress(order.id, dir, { fileName: "photo.psd" });
    const needQcEvt = agentEvent(order.id, dir, { eventType: "file_created", filePath: needQcFile, fileName: "photo.psd" });
    await routeAgentEvent(needQcEvt);
    await routeAgentEvent(needQcEvt);

    const updated = await item(order.id);
    expect(updated?.status).toBe("need_qc");
    await expect(
      prisma.fileInstance.count({ where: { workflowItemId: updated!.id, folderType: "need_qc" } })
    ).resolves.toBe(1);
  });

  it("QC folder deletion flags the order but keeps the assignment", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const qcDir = path.join(dir, "_Need_QC", "_CH_md. saydul islam_1060_QC");
    await fs.mkdir(qcDir, { recursive: true });

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "folder_created",
        filePath: qcDir,
        fileName: "_CH_md. saydul islam_1060_QC",
        folderName: "_CH_md. saydul islam_1060_QC",
      })
    );

    expect(await prisma.orderAssignedQc.count({ where: { orderId: order.id } })).toBe(1);

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "folder_deleted",
        filePath: qcDir,
        fileName: "_CH_md. saydul islam_1060_QC",
        folderName: "_CH_md. saydul islam_1060_QC",
      })
    );

    const assignment = await prisma.orderAssignedQc.findFirst({ where: { orderId: order.id } });
    expect(assignment).toBeTruthy();
    const flag = await prisma.fileFlag.findFirst({ where: { orderId: order.id, flagType: "qc_folder_removed" } });
    expect(flag?.details).toContain("assignment retained");
  });

  it("registers nested inventory folders with duplicate basenames and flags both items", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-nested-"));
    await fs.mkdir(path.join(dir, "Batch A"), { recursive: true });
    await fs.mkdir(path.join(dir, "Batch B"), { recursive: true });
    await fs.writeFile(path.join(dir, "Batch A", "photo.jpg"), "raw-a");
    await fs.writeFile(path.join(dir, "Batch B", "photo.jpg"), "raw-b");

    const order = await prisma.order.create({
      data: {
        folderName: `Nested_${Date.now()}`,
        folderPath: dir,
        avgEditMinutes: 15,
        status: "not_started",
        shiftId,
        assignedDesigners: { create: [{ designerName: "Abul Kalam_1474", shiftId }] },
      },
    });
    cleanup.push({ orderId: order.id, dir });

    await registerOrderInventory(order.id, dir);

    const items = await prisma.workflowItem.findMany({ where: { orderId: order.id }, orderBy: { inventoryRelativePath: "asc" } });
    expect(items).toHaveLength(2);
    expect(items.map((entry) => entry.inventoryRelativePath)).toEqual(["Batch A/photo.jpg", "Batch B/photo.jpg"]);

    const duplicateFlags = await prisma.fileFlag.findMany({
      where: { orderId: order.id, flagType: "duplicate_file_name" },
    });
    expect(duplicateFlags).toHaveLength(2);
  });

  it("duplicate basename items keep flowing when inventory subfolders disambiguate paths", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-dup-flow-"));
    await fs.mkdir(path.join(dir, "Batch A"), { recursive: true });
    await fs.mkdir(path.join(dir, "Batch B"), { recursive: true });
    await fs.writeFile(path.join(dir, "Batch A", "photo.jpg"), "raw-a");
    await fs.writeFile(path.join(dir, "Batch B", "photo.jpg"), "raw-b");

    const order = await prisma.order.create({
      data: {
        folderName: `DupFlow_${Date.now()}`,
        folderPath: dir,
        avgEditMinutes: 15,
        status: "not_started",
        shiftId,
        assignedDesigners: { create: [{ designerName: "Abul Kalam_1474", shiftId }] },
      },
    });
    cleanup.push({ orderId: order.id, dir });

    await registerOrderInventory(order.id, dir);
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);

    const batchADesignerFile = path.join(dir, "Abul Kalam_1474", "Batch A", "photo.psd");
    await fs.mkdir(path.dirname(batchADesignerFile), { recursive: true });
    await fs.writeFile(batchADesignerFile, "edited-a");
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: batchADesignerFile,
        fileName: "photo.psd",
      })
    );

    const batchANeedQcFile = path.join(dir, "_Need_QC", "Batch A", "photo.psd");
    await fs.mkdir(path.dirname(batchANeedQcFile), { recursive: true });
    await fs.writeFile(batchANeedQcFile, "edited-a");
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: batchANeedQcFile,
        fileName: "photo.psd",
        fromPath: batchADesignerFile,
      })
    );

    const itemA = await item(order.id, "photo", "Batch A/photo.jpg");
    const itemB = await item(order.id, "photo", "Batch B/photo.jpg");
    expect(itemA?.status).toBe("need_qc");
    expect(itemB?.status).toBe("not_started");

    const duplicateFlags = await prisma.fileFlag.findMany({
      where: { orderId: order.id, flagType: "duplicate_file_name" },
    });
    expect(duplicateFlags).toHaveLength(2);
  });

  it("tracks in_progress when a nested batch folder is copied into a designer folder", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-batch-copy-"));
    await fs.mkdir(path.join(dir, "Batch A"), { recursive: true });
    await fs.writeFile(path.join(dir, "Batch A", "photo.jpg"), "raw");

    const order = await prisma.order.create({
      data: {
        folderName: `BatchCopy_${Date.now()}`,
        folderPath: dir,
        avgEditMinutes: 15,
        status: "not_started",
        shiftId,
        assignedDesigners: { create: [{ designerName: "Abul Kalam_1474", shiftId }] },
      },
    });
    cleanup.push({ orderId: order.id, dir });

    await registerOrderInventory(order.id, dir);
    await ensureDesignerFolders(dir, ["Abul Kalam_1474"]);

    const designerBatchDir = path.join(dir, "Abul Kalam_1474", "Batch A");
    await fs.mkdir(designerBatchDir, { recursive: true });
    const designerFile = path.join(designerBatchDir, "photo.jpg");
    await fs.copyFile(path.join(dir, "Batch A", "photo.jpg"), designerFile);

    await routeAgentEvent(
      agentEvent(order.id, dir, { eventType: "file_created", filePath: designerFile, fileName: "photo.jpg" })
    );

    const tracked = await item(order.id, "photo", "Batch A/photo.jpg");
    expect(tracked?.status).toBe("in_progress");
    expect(tracked?.designerName).toContain("Abul Kalam");
  });
});

