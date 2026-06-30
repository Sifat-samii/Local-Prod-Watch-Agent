import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { routeAgentEvent } from "@/lib/event-router";
import { processDesignerCopyReadBatch, registerOrderInventory } from "@/lib/state-engine";
import type { AgentEventPayload } from "@production-tracker/shared-types";

describe("workflow integration", () => {
  let shiftId: string;
  const cleanup: Array<{ orderId: string; dir: string }> = [];

  beforeAll(async () => {
    const shift = await prisma.shift.findFirst();
    if (!shift) throw new Error("Run pnpm db:seed before integration tests");
    shiftId = shift.id;
  });

  afterEach(async () => {
    for (const { orderId, dir } of cleanup.splice(0)) {
      await prisma.fileRevertLog.deleteMany({ where: { orderId } });
      await prisma.fileInstance.deleteMany({ where: { workflowItem: { orderId } } });
      await prisma.fileEvent.deleteMany({ where: { orderId } });
      await prisma.fileFlag.deleteMany({ where: { orderId } });
      await prisma.hourlyPerformance.deleteMany({ where: { orderId } });
      await prisma.workflowItem.deleteMany({ where: { orderId } });
      await prisma.workflowFolder.deleteMany({ where: { orderId } });
      await prisma.orderAssignedDesigner.deleteMany({ where: { orderId } });
      await prisma.orderDiscoveredDesigner.deleteMany({ where: { orderId } });
      await prisma.agentWatch.deleteMany({ where: { orderId } });
      await prisma.order.delete({ where: { id: orderId } }).catch(() => {});
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  async function setupOrder(rawFiles: string[], assigned?: string[]) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-flow-"));
    for (const f of rawFiles) {
      await fs.writeFile(path.join(dir, f), "raw-image-data");
    }

    const order = await prisma.order.create({
      data: {
        folderName: `Test_${Date.now()}`,
        folderPath: dir,
        avgEditMinutes: 15,
        status: "not_started",
        shiftId,
        assignedDesigners: assigned
          ? { create: assigned.map((designerName) => ({ designerName, shiftId })) }
          : undefined,
      },
    });

    await registerOrderInventory(order.id, dir);
    cleanup.push({ orderId: order.id, dir });
    return { order, dir };
  }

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

  it("folder_created → designer folder tracked", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerDir = path.join(dir, "Asif_2312");
    await fs.mkdir(designerDir);

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "folder_created",
        filePath: designerDir,
        fileName: "Asif_2312",
        folderName: "Asif_2312",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const folder = await prisma.workflowFolder.findFirst({
      where: { orderId: order.id, folderName: "Asif_2312" },
    });
    expect(folder?.folderType).toBe("designer");
  });

  it("file_created in designer folder → claimed", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.designerName).toBe("Asif_2312");

    const updatedOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updatedOrder?.status).toBe("in_progress");
  });

  it("duplicate file_created does not reset claimed state", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    const evt = agentEvent(order.id, dir, {
      eventType: "file_created",
      filePath: designerFile,
      fileName: "photo.psd",
    });
    await routeAgentEvent(evt);

    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    const firstClaimedAt = item?.claimedAt;

    await routeAgentEvent(evt);
    const instances = await prisma.fileInstance.count({
      where: { workflowItemId: item!.id },
    });
    expect(instances).toBe(1);

    const after = await prisma.workflowItem.findUnique({ where: { id: item!.id } });
    expect(after?.claimedAt?.getTime()).toBe(firstClaimedAt?.getTime());
  });

  it("file_access_changed with read on claimed file → in_progress", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: designerFile,
        fileName: "photo.psd",
        accessKind: "read",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("in_progress");
    expect(item?.inProgressAt).toBeTruthy();
  });

  it("batch copy read on multiple claimed files → all in_progress", async () => {
    const { order, dir } = await setupOrder(["a.jpg", "b.jpg", "c.jpg"], ["Asif_2312"]);
    const designerDir = path.join(dir, "Asif_2312");
    await fs.mkdir(designerDir, { recursive: true });

    const files = [
      { base: "a", path: path.join(designerDir, "a.psd") },
      { base: "b", path: path.join(designerDir, "b.psd") },
      { base: "c", path: path.join(designerDir, "c.psd") },
    ];

    for (const f of files) {
      await fs.writeFile(f.path, "edited");
      await routeAgentEvent(
        agentEvent(order.id, dir, {
          eventType: "file_created",
          filePath: f.path,
          fileName: path.basename(f.path),
        })
      );
    }

    const copyEvents = files.map((f) =>
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: f.path,
        fileName: path.basename(f.path),
        accessKind: "read",
      })
    );

    await Promise.all(copyEvents.map((event) => routeAgentEvent(event)));

    for (const f of files) {
      const item = await prisma.workflowItem.findUnique({
        where: { orderId_baseName: { orderId: order.id, baseName: f.base } },
      });
      expect(item?.status).toBe("in_progress");
      expect(item?.inProgressAt).toBeTruthy();
    }
  });

  it("batch copy read via processDesignerCopyReadBatch promotes all 6 files", async () => {
    const bases = ["a", "b", "c", "d", "e", "f"];
    const { order, dir } = await setupOrder(
      bases.map((b) => `${b}.jpg`),
      ["Asif_2312"]
    );
    const designerDir = path.join(dir, "Asif_2312");
    await fs.mkdir(designerDir, { recursive: true });

    const files = bases.map((base) => ({
      base,
      path: path.join(designerDir, `${base}.psd`),
    }));

    for (const f of files) {
      await fs.writeFile(f.path, "edited");
      await routeAgentEvent(
        agentEvent(order.id, dir, {
          eventType: "file_created",
          filePath: f.path,
          fileName: path.basename(f.path),
        })
      );
    }

    const copyEvents = files.map((f) =>
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: f.path,
        fileName: path.basename(f.path),
        accessKind: "read",
      })
    );

    const { promoted } = await processDesignerCopyReadBatch(order.id, dir, copyEvents);
    expect(promoted).toBe(6);

    for (const f of files) {
      const item = await prisma.workflowItem.findUnique({
        where: { orderId_baseName: { orderId: order.id, baseName: f.base } },
      });
      expect(item?.status).toBe("in_progress");
    }
  });

  it("file_access_changed with read syncs a missed designer claim without starting work", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: designerFile,
        fileName: "photo.psd",
        accessKind: "read",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.designerName).toBe("Asif_2312");
    expect(item?.claimedAt).toBeTruthy();
    expect(item?.inProgressAt).toBeNull();
  });

  it("file_access_changed with modify (edit in folder) stays claimed", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: designerFile,
        fileName: "photo.psd",
        accessKind: "modify",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.inProgressAt).toBeNull();
  });

  it("file_removed_from_designer on claimed file stays claimed (copy-only rule)", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_removed_from_designer",
        filePath: designerFile,
        fileName: "photo.psd",
        fromPath: designerFile,
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.inProgressAt).toBeNull();
  });

  it("file_removed_from_designer syncs a missed designer claim without starting work", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_removed_from_designer",
        filePath: designerFile,
        fileName: "photo.psd",
        fromPath: designerFile,
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.designerName).toBe("Asif_2312");
    expect(item?.claimedAt).toBeTruthy();
    expect(item?.inProgressAt).toBeNull();
  });

  it("file_access_changed modify on claimed file stays claimed", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: designerFile,
        fileName: "photo.psd",
        accessKind: "modify",
      })
    );

    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.inProgressAt).toBeNull();
  });

  it("file moved from designer folder outside order stays claimed (copy-only rule)", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    const externalFile = "D:\\Work\\photo.psd";
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        filePath: externalFile,
        fileName: "photo.psd",
        fromPath: designerFile,
        toPath: externalFile,
      })
    );

    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.inProgressAt).toBeNull();
  });

  it("Need QC paste → deferred tier and need_qc status", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const needQcDir = path.join(dir, "Need_QC");
    await fs.mkdir(needQcDir);
    const qcFile = path.join(needQcDir, "photo.png");
    await fs.writeFile(qcFile, "qc");

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: qcFile,
        fileName: "photo.png",
      })
    );

    expect(result.refreshTier).toBe("deferred");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("need_qc");
    expect(item?.needQcFileName).toBe("photo.png");
  });

  it("Need QC with unknown basename → error flag", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const needQcDir = path.join(dir, "Need_QC");
    await fs.mkdir(needQcDir);
    const qcFile = path.join(needQcDir, "unknown.png");
    await fs.writeFile(qcFile, "qc");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: qcFile,
        fileName: "unknown.png",
      })
    );

    const flag = await prisma.fileFlag.findFirst({
      where: { orderId: order.id, flagType: "error_file_name" },
    });
    expect(flag).toBeTruthy();
  });

  it("unassigned designer folder → flag once", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"]);
    const designerDir = path.join(dir, "Rogue_9999");
    await fs.mkdir(designerDir);

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "folder_created",
        filePath: designerDir,
        fileName: "Rogue_9999",
        folderName: "Rogue_9999",
      })
    );

    const designerFile = path.join(designerDir, "photo.psd");
    await fs.writeFile(designerFile, "x");
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const flags = await prisma.fileFlag.findMany({
      where: { orderId: order.id, flagType: "unassigned_worker" },
    });
    expect(flags).toHaveLength(1);
  });

  it("matches basename case-insensitively when claiming", async () => {
    const { order, dir } = await setupOrder(["Photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id, baseName: "Photo" } });
    expect(item?.status).toBe("claimed");
  });

  it("folder assignment matches regardless of folder casing", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerDir = path.join(dir, "asif_2312");
    await fs.mkdir(designerDir);
    const designerFile = path.join(designerDir, "photo.psd");
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id, baseName: "photo" } });
    expect(item?.status).toBe("claimed");
    expect(item?.designerName).toBe("Asif_2312");

    const flags = await prisma.fileFlag.findMany({
      where: { orderId: order.id, flagType: "unassigned_worker" },
    });
    expect(flags).toHaveLength(0);
  });

  it("claimed file is tracked in workflow", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const item = await prisma.workflowItem.findFirst({ where: { orderId: order.id, baseName: "photo" } });
    expect(item?.status).toBe("claimed");
  });

  it("folder_deleted removes tracked designer folder", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerDir = path.join(dir, "Asif_2312");
    await fs.mkdir(designerDir);

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "folder_created",
        filePath: designerDir,
        fileName: "Asif_2312",
        folderName: "Asif_2312",
      })
    );

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "folder_deleted",
        filePath: designerDir,
        fileName: "Asif_2312",
        folderName: "Asif_2312",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const folder = await prisma.workflowFolder.findFirst({
      where: { orderId: order.id, folderName: "Asif_2312" },
    });
    expect(folder).toBeNull();
  });

  it("new file at order root → not_started while frozen inventory count is preserved", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const newFile = path.join(dir, "extra.jpg");
    await fs.writeFile(newFile, "new");

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: newFile,
        fileName: "extra.jpg",
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "extra" } },
    });
    expect(item?.status).toBe("not_started");
    const updated = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updated?.totalImageCount).toBe(1);
  });

  it("file moved back to order root → always not_started", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    const rootFile = path.join(dir, "photo.jpg");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        filePath: rootFile,
        fileName: "photo.jpg",
        fromPath: designerFile,
        toPath: rootFile,
      })
    );

    expect(result.refreshTier).toBe("instant");
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("not_started");
    expect(item?.isReverted).toBe(true);
    expect(item?.designerName).toBeNull();
    expect(item?.claimedAt).toBeNull();

    const revertLog = await prisma.fileRevertLog.findFirst({
      where: { orderId: order.id, baseName: "photo" },
    });
    expect(revertLog?.fileName).toBe("photo.jpg");
    expect(revertLog?.revertedByDesigner).toBe("Asif_2312");
    expect(revertLog?.previousStatus).toBe("claimed");
    expect(revertLog?.reviewed).toBe(false);

    const revertEvent = await prisma.fileEvent.findFirst({
      where: { orderId: order.id, eventType: "file_reverted", workflowItemId: item!.id },
    });
    expect(revertEvent).toBeTruthy();
  });

  it("in_progress file returned to order root with matching extension → reverted", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    const rootFile = path.join(dir, "photo.jpg");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: designerFile,
        fileName: "photo.psd",
        accessKind: "read",
      })
    );

    let item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("in_progress");

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        filePath: rootFile,
        fileName: "photo.jpg",
        fromPath: designerFile,
        toPath: rootFile,
      })
    );

    expect(result.refreshTier).toBe("instant");
    item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("not_started");
    expect(item?.isReverted).toBe(true);
    expect(item?.designerName).toBeNull();
    expect(item?.inProgressAt).toBeNull();

    const revertLog = await prisma.fileRevertLog.findFirst({
      where: { orderId: order.id, baseName: "photo" },
    });
    expect(revertLog?.revertedByDesigner).toBe("Asif_2312");
    expect(revertLog?.previousStatus).toBe("in_progress");
  });

  it("in_progress returned to order root with different extension stays in_progress", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    const rootFile = path.join(dir, "photo.png");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_access_changed",
        filePath: designerFile,
        fileName: "photo.psd",
        accessKind: "read",
      })
    );

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: rootFile,
        fileName: "photo.png",
      })
    );

    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("in_progress");
    expect(item?.isReverted).toBe(false);
  });

  it("reverted file claimed again when moved to another designer folder", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312", "Zubair_1522"]);
    const asifFile = path.join(dir, "Asif_2312", "photo.psd");
    const zubairDir = path.join(dir, "Zubair_1522");
    const zubairFile = path.join(zubairDir, "photo.psd");
    const rootFile = path.join(dir, "photo.jpg");
    await fs.mkdir(path.dirname(asifFile), { recursive: true });
    await fs.writeFile(asifFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: asifFile,
        fileName: "photo.psd",
      })
    );
    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_moved",
        filePath: rootFile,
        fileName: "photo.jpg",
        fromPath: asifFile,
        toPath: rootFile,
      })
    );

    let item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("not_started");
    expect(item?.isReverted).toBe(true);

    await fs.mkdir(zubairDir, { recursive: true });
    await fs.writeFile(zubairFile, "taken by zubair");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: zubairFile,
        fileName: "photo.psd",
      })
    );

    item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.isReverted).toBe(false);
    expect(item?.designerName).toBe("Zubair_1522");
  });

  it("reconciliation keeps claimed when raw copy remains at order root", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    let item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");

    await fs.writeFile(path.join(dir, "photo.jpg"), "back at root");

    const { reconcileOrderFromDisk } = await import("@/lib/order-reconcile");
    await reconcileOrderFromDisk(order.id, dir);

    item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.designerName).toBe("Asif_2312");
  });

  it("reconciliation resets to not_started when file exists only at order root", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    await fs.rm(designerFile);
    await fs.writeFile(path.join(dir, "photo.jpg"), "only at root");

    const { reconcileOrderFromDisk } = await import("@/lib/order-reconcile");
    await reconcileOrderFromDisk(order.id, dir);

    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("not_started");
    expect(item?.isReverted).toBe(true);
    expect(item?.designerName).toBeNull();
  });

  it("reconciliation event routes and refreshes", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");
    await fs.writeFile(path.join(dir, "photo.jpg"), "also at root");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    const result = await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "reconciliation",
        filePath: dir,
        fileName: "sync",
      })
    );

    expect(result.refreshTier).toBe("instant");
    expect(result.skipped).toBeFalsy();
    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("claimed");
    expect(item?.designerName).toBe("Asif_2312");
  });

  it("reconciliation preserves in_progress designer files", async () => {
    const { order, dir } = await setupOrder(["photo.jpg"], ["Asif_2312"]);
    const designerFile = path.join(dir, "Asif_2312", "photo.psd");
    await fs.mkdir(path.dirname(designerFile), { recursive: true });
    await fs.writeFile(designerFile, "edited");

    await routeAgentEvent(
      agentEvent(order.id, dir, {
        eventType: "file_created",
        filePath: designerFile,
        fileName: "photo.psd",
      })
    );

    await prisma.workflowItem.update({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
      data: { status: "in_progress", inProgressAt: new Date() },
    });

    const { reconcileOrderFromDisk } = await import("@/lib/order-reconcile");
    await reconcileOrderFromDisk(order.id, dir);

    const item = await prisma.workflowItem.findUnique({
      where: { orderId_baseName: { orderId: order.id, baseName: "photo" } },
    });
    expect(item?.status).toBe("in_progress");
    expect(item?.claimedAt).toBeTruthy();
    expect(item?.inProgressAt).toBeTruthy();
  });
});


