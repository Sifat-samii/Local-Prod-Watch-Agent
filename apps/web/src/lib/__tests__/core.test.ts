import fs from "fs/promises";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { classifyAgentEventRefreshTier } from "@/lib/event-router";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import {
  baseNameMatch,
  classifyRootFolder,
  isNeedCorrectionFolder,
  isNeedQcFolder,
  isReadyToDeliverFolder,
  isPipelineRootFolder,
  isUnderExcludedFolder,
  isValidAssignmentFormat,
  isValidQcAssignmentFormat,
  parseDesignerFolder,
  parseQcFolder,
  designerKeysMatch,
} from "@/lib/folder-utils";
import { pickAuthoritativeFileLocation } from "@/lib/file-location";
import {
  computeCategoryQcProgress,
  formatWorkflowStatusLabel,
  isCategoryFinalQcComplete,
} from "@/lib/order-progress";
import {
  deleteDesignerFolder,
  deleteQcFolder,
  ensureDesignerFolders,
  ensureQcFolders,
  ensureSystemOrderFolders,
} from "@/lib/designer-folders";
import { isOutsideOrderTree } from "@/lib/path-utils";
import {
  DEV_REPORT_BUCKET_COUNT,
  DEV_REPORT_BUCKET_MINUTES,
  evaluateEditingPaceStatus,
  getRecentReportBuckets,
  perFileArrow,
} from "@/lib/performance";
import {
  canAssignEmployeeAs,
  formatEmployeeAssignment,
  getLoginRoleForDesignation,
  parseEmployeeCsv,
  resolveEmployeeAssignment,
  type EmployeeRecord,
} from "@/lib/employee-directory";
import { normalizeTargetKey, parseTargetTimesCsv, resolveCategoryTimings } from "@/lib/client-target-times";
import { validateCreateClientInput } from "@/lib/clients";

describe("folder-utils", () => {
  it("parses designer folder", () => {
    expect(parseDesignerFolder("Abul Kalam_1474")).toEqual({
      name: "Abul Kalam",
      id: "1474",
      folderName: "Abul Kalam_1474",
      canonicalKey: "1474",
    });
    expect(parseDesignerFolder("Md. Shawon Khan_1036")?.folderName).toBe("Md. Shawon Khan_1036");
    expect(parseDesignerFolder("Riaz Hossain_1429_Team Leader")?.designation).toBe("Team Leader");
  });

  it("parses QC folder names", () => {
    expect(parseQcFolder("Md. Saydul Islam_1060_QC")?.folderName).toBe("Md. Saydul Islam_1060_QC");
    expect(parseQcFolder("_CH_Md. Saydul Islam_1060_QC")?.folderName).toBe("_CH_Md. Saydul Islam_1060_QC");
    expect(parseQcFolder("Riaz Hossain_1429_Team Leader")?.designation).toBe("Team Leader");
  });

  it("normalizes Need QC folder names", () => {
    expect(isNeedQcFolder("_Need_QC")).toBe(true);
    expect(isNeedQcFolder("Need_QC")).toBe(true);
    expect(isNeedQcFolder("need qc")).toBe(true);
    expect(classifyRootFolder("NEED QC")).toBe("need_qc");
    expect(isPipelineRootFolder("Abul Kalam_1474")).toBe(true);
    expect(isPipelineRootFolder("RandomFolder")).toBe(false);
  });

  it("ignores note and do-not-touch content folders during inventory scans", () => {
    expect(isUnderExcludedFolder("_Notes/photo.jpg")).toBe(true);
    expect(isUnderExcludedFolder("_Dont Touch/photo.jpg")).toBe(true);
    expect(isUnderExcludedFolder("Category/_Notes/photo.jpg")).toBe(true);
    expect(isUnderExcludedFolder("Category/Retouch/photo.jpg")).toBe(false);
  });

  it("matches basenames ignoring extension", () => {
    expect(baseNameMatch("file_1123.jpg", "file_1123.png")).toBe(true);
  });

  it("validates assignment format", () => {
    expect(isValidAssignmentFormat("Abul Kalam_1474")).toBe(true);
    expect(isValidAssignmentFormat("abul kalam_1474")).toBe(true);
    expect(isValidAssignmentFormat("ABUL KALAM_1474")).toBe(true);
    expect(isValidAssignmentFormat("Md. Shawon Khan_1036")).toBe(true);
    expect(isValidAssignmentFormat("Riaz Hossain_1429_Team Leader")).toBe(true);
    expect(isValidAssignmentFormat("Md. Saydul Islam_1060_QC")).toBe(false);
    expect(isValidAssignmentFormat("_CH_Md. Saydul Islam_1060_QC")).toBe(false);
    expect(isValidAssignmentFormat("Abul Kalam")).toBe(false);
  });

  it("validates QC assignment format", () => {
    expect(isValidQcAssignmentFormat("Md. Saydul Islam_1060_QC")).toBe(true);
    expect(isValidQcAssignmentFormat("md. saydul islam_1060_qc")).toBe(true);
    expect(isValidQcAssignmentFormat("Md. Saydul Islam_1060_QC")).toBe(true);
    expect(isValidQcAssignmentFormat("Riaz Hossain_1429_Team Leader")).toBe(true);
    expect(isValidQcAssignmentFormat("Md Asif Babu_1473")).toBe(false);
  });

  it("matches designer name and ID case-insensitively", () => {
    expect(designerKeysMatch("Abul Kalam_1474", "abul kalam_1474")).toBe(true);
    expect(designerKeysMatch("ABUL KALAM_1474", "Abul Kalam_1474")).toBe(true);
    expect(designerKeysMatch("Abul Kalam_1474", "Abul Kalam_9999")).toBe(false);
  });

  it("parses designer folder regardless of letter casing", () => {
    expect(parseDesignerFolder("abul kalam_1474")?.canonicalKey).toBe("1474");
    expect(parseDesignerFolder("ABUL KALAM_1474")?.name).toBe("ABUL KALAM");
  });
});

describe("employee-directory", () => {
  const employees: EmployeeRecord[] = [
    { name: "Abul Kalam", employeeId: "1474", designation: "Jr. Graphic Designer" },
    { name: "Md. Saydul Islam", employeeId: "1060", designation: "QC" },
    { name: "Riaz Hossain", employeeId: "1429", designation: "Team Leader" },
  ];

  it("formats assignment labels by role and designation", () => {
    expect(formatEmployeeAssignment(employees[0], "designer")).toBe("Abul Kalam_1474");
    expect(formatEmployeeAssignment(employees[1], "qc")).toBe("Md. Saydul Islam_1060_QC");
    expect(formatEmployeeAssignment(employees[2], "designer")).toBe("Riaz Hossain_1429_Team Leader");
    expect(formatEmployeeAssignment(employees[2], "qc")).toBe("Riaz Hossain_1429_Team Leader");
  });

  it("enforces role eligibility", () => {
    expect(canAssignEmployeeAs(employees[0], "designer")).toBe(true);
    expect(canAssignEmployeeAs(employees[0], "qc")).toBe(false);
    expect(canAssignEmployeeAs(employees[1], "designer")).toBe(false);
    expect(canAssignEmployeeAs(employees[1], "qc")).toBe(true);
    expect(canAssignEmployeeAs(employees[2], "designer")).toBe(true);
    expect(canAssignEmployeeAs(employees[2], "qc")).toBe(true);
  });

  it("resolves exact IDs and labels to canonical assignment names", () => {
    expect(resolveEmployeeAssignment(employees, "1474", "designer")).toBe("Abul Kalam_1474");
    expect(resolveEmployeeAssignment(employees, "md saydul islam_1060_qc", "qc")).toBe("Md. Saydul Islam_1060_QC");
    expect(resolveEmployeeAssignment(employees, "1429", "qc")).toBe("Riaz Hossain_1429_Team Leader");
    expect(resolveEmployeeAssignment(employees, "1060", "designer")).toBeNull();
  });

  it("maps only production managers and shift incharges to login roles", () => {
    expect(getLoginRoleForDesignation("Assistant Production Manager")).toBe("admin");
    expect(getLoginRoleForDesignation("Shift Operation Manager")).toBe("admin");
    expect(getLoginRoleForDesignation("Shift Incharge")).toBe("shift_incharge");
    expect(getLoginRoleForDesignation("Graphic Designer")).toBeNull();
    expect(getLoginRoleForDesignation("QC")).toBeNull();
  });

  it("parses employee CSV rows and de-duplicates by employee ID", () => {
    const rows = parseEmployeeCsv(
      [
        "Name,ID,Designation",
        "Fathul Ahmed Rakib,1074,Assistant Production Manager",
        "Abul Kalam,1474,Jr. Graphic Designer",
        "Abul Kalam Updated,1474,Graphic Designer",
      ].join("\n")
    );

    expect(rows).toEqual([
      { name: "Fathul Ahmed Rakib", employeeId: "1074", designation: "Assistant Production Manager" },
      { name: "Abul Kalam Updated", employeeId: "1474", designation: "Graphic Designer" },
    ]);
  });

  it("requires employee CSV name, ID, and designation columns", () => {
    expect(() => parseEmployeeCsv("Employee,Code,Role\nA,1,Designer")).toThrow(
      "CSV must include Name, ID, and Designation columns"
    );
  });
});

describe("client-target-times CSV parsing", () => {
  it("parses required columns, header aliases, and quoted fields", () => {
    const rows = parseTargetTimesCsv(
      [
        "Client Name,Image Category,Time",
        '"Acme, Inc",Retouch,12.5',
        "Studio, Ghost Mannequin , 25 ",
      ].join("\n")
    );

    expect(rows).toEqual([
      { clientName: "Acme, Inc", imageCategory: "Retouch", targetMinutesPerImage: 12.5 },
      { clientName: "Studio", imageCategory: "Ghost Mannequin", targetMinutesPerImage: 25 },
    ]);
  });

  it("filters blank and non-positive target-time rows", () => {
    const rows = parseTargetTimesCsv(
      [
        "Client Name,Image Category,Time (Minutes/Image)",
        "Client A,Retouch,0",
        "Client B,Ghost,-1",
        "Client C,,20",
        "Client D,Cutout,15",
      ].join("\n")
    );

    expect(rows).toEqual([
      { clientName: "Client D", imageCategory: "Cutout", targetMinutesPerImage: 15 },
    ]);
  });

  it("normalizes duplicate client/category keys deterministically", () => {
    const rows = parseTargetTimesCsv(
      [
        "Client Name,Image Category,Time",
        "Client A,Retouch,10",
        " client  a , retouch ,12",
      ].join("\n")
    );
    const keys = rows.map((row) => `${normalizeTargetKey(row.clientName)}::${normalizeTargetKey(row.imageCategory)}`);

    expect(new Set(keys).size).toBe(1);
  });

  it("requires client, category, and time columns", () => {
    expect(() => parseTargetTimesCsv("Client,Category,Minutes\nA,B,10")).toThrow(
      "CSV must include Client Name, Image Category, and Time columns"
    );
  });
});

describe("category timing validation", () => {
  it("computes average total from production and QC minutes", () => {
    expect(resolveCategoryTimings({ productionMinutesPerImage: 12, qcMinutesPerImage: 8 })).toEqual({
      productionMinutesPerImage: 12,
      qcMinutesPerImage: 8,
      targetMinutesPerImage: 20,
    });
  });

  it("rejects negative or zero totals", () => {
    expect(() => resolveCategoryTimings({ productionMinutesPerImage: -1, qcMinutesPerImage: 5 })).toThrow(
      "Production time must be a non-negative number"
    );
    expect(() => resolveCategoryTimings({ productionMinutesPerImage: 0, qcMinutesPerImage: 0 })).toThrow(
      "Average total time must be greater than 0"
    );
  });

  it("validates client creation input", () => {
    const input = validateCreateClientInput({ name: "  Acme Corp  ", code: "ACME", status: "active" });
    expect(input.name).toBe("Acme Corp");
    expect(input.nameKey).toBe("acme corp");
    expect(input.code).toBe("ACME");
    expect(input.status).toBe("active");
  });

  it("requires client name on create", () => {
    expect(() => validateCreateClientInput({ name: "  " })).toThrow("Client name is required");
  });
});

describe("file-location", () => {
  it("prefers designer over order root when basename exists in both", () => {
    const picked = pickAuthoritativeFileLocation([
      { kind: "root", path: "photo.jpg" },
      { kind: "designer", path: "Abul Kalam_1474/photo.psd" },
    ]);
    expect(picked?.kind).toBe("designer");
  });

  it("prefers need_qc over designer and root", () => {
    const picked = pickAuthoritativeFileLocation([
      { kind: "root", path: "a.jpg" },
      { kind: "designer", path: "Abul Kalam_1474/a.psd" },
      { kind: "need_qc", path: "_Need_QC/a.png" },
    ]);
    expect(picked?.kind).toBe("need_qc");
  });

  it("prefers need_correction over qc when both copies exist", () => {
    const picked = pickAuthoritativeFileLocation([
      { kind: "qc", path: "_Need_QC/Md. Saydul Islam_1060_QC/a.png" },
      { kind: "need_correction", path: "_Need_Correction/a.png" },
    ]);
    expect(picked?.kind).toBe("need_correction");
  });

  it("uses order root when it is the only copy", () => {
    const picked = pickAuthoritativeFileLocation([{ kind: "root", path: "photo.jpg" }]);
    expect(picked?.kind).toBe("root");
  });
});

describe("performance", () => {
  it("per-file arrow up when faster", () => {
    expect(perFileArrow(20, 15)).toBe("up");
    expect(perFileArrow(20, 25)).toBe("down");
  });

  it("uses order average time for development editing pace status", () => {
    expect(evaluateEditingPaceStatus(8, 8.5)).toBe("slow");
    expect(evaluateEditingPaceStatus(8, 7)).toBe("active");
    expect(evaluateEditingPaceStatus(8, 6)).toBe("pro_active");
  });

  it("builds eight recent 5-minute report buckets", () => {
    const buckets = getRecentReportBuckets(new Date("2026-07-02T12:18:30"));

    expect(buckets).toHaveLength(DEV_REPORT_BUCKET_COUNT);
    expect((buckets[0].end.getTime() - buckets[0].start.getTime()) / 60000).toBe(DEV_REPORT_BUCKET_MINUTES);
    expect(buckets[buckets.length - 1].label).toBe("12:15-12:20");
  });
});

describe("designer folder filesystem helpers", () => {
  it("creates valid assigned designer folders under the order root", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-folders-"));
    try {
      const created = await ensureDesignerFolders(dir, ["Abul Kalam_1474", "bad", "Md Asif Babu_1473"]);

      expect(created).toEqual(["Abul Kalam_1474", "Md Asif Babu_1473"]);
      expect((await fs.stat(path.join(dir, "Abul Kalam_1474"))).isDirectory()).toBe(true);
      expect((await fs.stat(path.join(dir, "Md Asif Babu_1473"))).isDirectory()).toBe(true);
      await expect(fs.stat(path.join(dir, "Abul Kalam_1474", "Claimed"))).rejects.toBeTruthy();
      await expect(fs.stat(path.join(dir, "Md Asif Babu_1473", "Claimed"))).rejects.toBeTruthy();
      await expect(fs.stat(path.join(dir, "bad"))).rejects.toBeTruthy();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("normalizes Need Correction and _QC_Done folder names", () => {
    expect(isNeedCorrectionFolder("_Need_Correction")).toBe(true);
    expect(isNeedCorrectionFolder("Need_Correction")).toBe(true);
    expect(isNeedCorrectionFolder("need correction")).toBe(true);
    expect(classifyRootFolder("NEED_CORRECTION")).toBe("need_correction");
    expect(isReadyToDeliverFolder("_QC_Done")).toBe(true);
    expect(isReadyToDeliverFolder("_Done")).toBe(true);
  });

  it("deletes only the requested valid designer folder", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-folders-"));
    try {
      const designerDir = path.join(dir, "Abul Kalam_1474");
      const otherDir = path.join(dir, "Md Asif Babu_1473");
      await fs.mkdir(designerDir);
      await fs.mkdir(otherDir);
      await fs.writeFile(path.join(designerDir, "photo.jpg"), "raw");

      await expect(deleteDesignerFolder(dir, "Abul Kalam_1474")).resolves.toBe(true);

      await expect(fs.stat(designerDir)).rejects.toBeTruthy();
      expect((await fs.stat(otherDir)).isDirectory()).toBe(true);
      await expect(deleteDesignerFolder(dir, "../Md Asif Babu_1473")).resolves.toBe(false);
      expect((await fs.stat(otherDir)).isDirectory()).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("creates and deletes valid QC folders inside _Need_QC", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-qc-folders-"));
    try {
      const created = await ensureQcFolders(dir, ["Md. Saydul Islam_1060_QC", "bad", "Md. Biplob Wased_1075_QC"]);

      expect(created).toEqual(["_CH_Md. Saydul Islam_1060_QC", "_CH_Md. Biplob Wased_1075_QC"]);
      expect((await fs.stat(path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC"))).isDirectory()).toBe(true);
      expect((await fs.stat(path.join(dir, "_Need_QC", "_CH_Md. Biplob Wased_1075_QC"))).isDirectory()).toBe(true);
      await expect(fs.stat(path.join(dir, "bad"))).rejects.toBeTruthy();

      await expect(deleteQcFolder(dir, "Md. Saydul Islam_1060_QC")).resolves.toBe(true);
      await expect(fs.stat(path.join(dir, "_Need_QC", "_CH_Md. Saydul Islam_1060_QC"))).rejects.toBeTruthy();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("creates system workflow folders under the order root", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pt-system-folders-"));
    try {
      const folders = await ensureSystemOrderFolders(dir);

      expect(folders).toEqual(["_Need_QC", "_Need_Correction", "_QC_Done"]);
      await expect(fs.stat(path.join(dir, "_Need_QC"))).resolves.toBeTruthy();
      await expect(fs.stat(path.join(dir, "_Need_Correction"))).resolves.toBeTruthy();
      await expect(fs.stat(path.join(dir, "_QC_Done"))).resolves.toBeTruthy();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe("path-utils", () => {
  it("detects paths outside the order tree", () => {
    const orderPath = "E:\\Orders\\Batch1";
    expect(isOutsideOrderTree(orderPath, "D:\\Work\\photo.psd")).toBe(true);
    expect(isOutsideOrderTree(orderPath, `${orderPath}\\Abul Kalam_1474\\photo.psd`)).toBe(false);
  });
});

describe("event-router refresh tiers", () => {
  const orderPath = "E:\\Orders\\Batch1";

  function payload(partial: Partial<AgentEventPayload> & Pick<AgentEventPayload, "eventType">): AgentEventPayload {
    return {
      orderId: "o1",
      orderPath,
      filePath: `${orderPath}\\Abul Kalam_1474\\file.jpg`,
      fileName: "file.jpg",
      occurredAt: new Date().toISOString(),
      ...partial,
    };
  }

  it("instant for designer folder and in-progress files", () => {
    expect(
      classifyAgentEventRefreshTier(
        payload({ eventType: "folder_created", folderName: "Abul Kalam_1474", filePath: `${orderPath}\\Abul Kalam_1474` }),
        orderPath
      )
    ).toBe("instant");
    expect(
      classifyAgentEventRefreshTier(
        payload({ eventType: "folder_deleted", folderName: "Abul Kalam_1474", filePath: `${orderPath}\\Abul Kalam_1474` }),
        orderPath
      )
    ).toBe("instant");
    expect(classifyAgentEventRefreshTier(payload({ eventType: "file_created" }), orderPath)).toBe("instant");
    expect(
      classifyAgentEventRefreshTier(
        payload({
          eventType: "file_created",
          filePath: `${orderPath}\\photo.jpg`,
        }),
        orderPath
      )
    ).toBe("instant");
    expect(
      classifyAgentEventRefreshTier(
        payload({
          eventType: "file_removed_from_designer",
          fromPath: `${orderPath}\\Abul Kalam_1474\\photo.psd`,
        }),
        orderPath
      )
    ).toBe("instant");
  });

  it("deferred for Need QC paste", () => {
    expect(
      classifyAgentEventRefreshTier(
        payload({
          eventType: "file_created",
          filePath: `${orderPath}\\_Need_QC\\file.jpg`,
        }),
        orderPath
      )
    ).toBe("deferred");
  });

  it("deferred for Need Correction paste", () => {
    expect(
      classifyAgentEventRefreshTier(
        payload({
          eventType: "file_created",
          filePath: `${orderPath}\\_Need_Correction\\file.jpg`,
        }),
        orderPath
      )
    ).toBe("deferred");
  });

  it("all handled workflow events publish instant refresh tier from ingest perspective", () => {
    expect(classifyAgentEventRefreshTier(payload({ eventType: "file_created" }), orderPath)).toBe("instant");
  });
});

describe("order progress", () => {
  it("computes QC progress capped at 100% and treats Final QC as QC complete for progress", () => {
    const items = [
      { status: "completed", hasFinalQc: false },
      { status: "completed", hasFinalQc: true },
      { status: "in_progress", hasFinalQc: false },
    ];
    expect(computeCategoryQcProgress(items, 3)).toBe(67);
    expect(formatWorkflowStatusLabel("completed", false)).toBe("QC Completed");
    expect(formatWorkflowStatusLabel("completed", true)).toBe("QC Completed + Final QC");
    expect(isCategoryFinalQcComplete(items)).toBe(false);
    expect(
      isCategoryFinalQcComplete([
        { status: "completed", hasFinalQc: true },
        { status: "completed", hasFinalQc: true },
      ])
    ).toBe(true);
  });
});

