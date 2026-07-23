import fs from "fs/promises";
import os from "os";
import path from "path";
import { describe, expect, it, vi } from "vitest";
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
  isDesignerRootFilePath,
} from "@/lib/folder-utils";
import {
  getDesignerInventorySuffix,
  inventoryPathsMatch,
  inventoryPathRefersToSameFile,
  extractInventoryRelativePath,
  isInventorySourcePath,
  normalizeInventoryPath,
  resolveInventoryPathFromFileLocation,
  findBestLocationForItem,
} from "@/lib/workflow-item-match";
import {
  enrichCorrectionLogsForHistory,
  enrichCorrectionLogsWithFirstEditBy,
  computeCorrectionElapsedSeconds,
  resolveCorrectionFolderDurationSeconds,
} from "@/lib/correction-workflow";
import { pickAuthoritativeFileLocation } from "@/lib/file-location";
import {
  computeCategoryQcProgress,
  formatWorkflowStatusLabel,
  isCategoryFinalQcComplete,
  isCategoryQcComplete,
  isCategoryProductionClosed,
  isMainOrderClosed,
  computeMainOrderDisplayStatus,
  computeCategoryDisplayStatus,
} from "@/lib/order-progress";
import {
  getShiftWindow,
  getPreviousShiftWindow,
  overtimeSecondsAfterScheduledEnd,
  overlapSeconds,
} from "@/lib/shift-window";
import {
  deleteDesignerFolder,
  deleteQcFolder,
  ensureDesignerFolders,
  ensureQcFolders,
  ensureSystemOrderFolders,
} from "@/lib/designer-folders";
import { isOutsideOrderTree } from "@/lib/path-utils";
import { evaluateEditingPaceStatus } from "@/lib/performance";
import {
  canAssignEmployeeAs,
  findSeedEmployeeById,
  formatEmployeeAssignment,
  getLoginRoleForDesignation,
  parseEmployeeCsv,
  resolveEmployeeAssignment,
  type EmployeeRecord,
} from "@/lib/employee-directory";
import { normalizeTargetKey, parseTargetTimesCsv, resolveCategoryTimings } from "@/lib/client-target-times";
import { approvedOvertimeToCsv } from "@/lib/admin-overtime";
import { escapeCsvCell, rowsToCsv } from "@/lib/csv-export";
import { validateCreateClientInput } from "@/lib/clients";
import {
  buildCategoryTimeReport,
  computeBatchAverageMinutes,
  computeFileTotalActualMinutes,
  computeQc2MinutesPerFile,
  productionBatchKey,
  resolveEffectiveQc1DurationSeconds,
  sortFileTimeBreakdowns,
} from "@/lib/time-tracking";
import {
  computeIssueSummary,
  computeStatusCounts,
} from "@/lib/order-overview";
import {
  parseRosterCsv,
  parseWeekMetaFromCsv,
  buildRosterGridRows,
  buildShiftColumnCells,
  buildShiftColumnSections,
  shiftCodeFromHour,
  countRosterOnDuty,
  resolveActiveRosterWeekLabel,
  resolveRosterOnDutyRowsForDate,
} from "@/lib/weekly-shift-roster-import";
import {
  buildWorkflowItemTimeline,
  resolveWorkflowItemCurrentPath,
  resolveWorkflowItemReadablePath,
} from "@/lib/workflow-item-timeline";
import {
  imagePreviewContentType,
  isBrowserPreviewableImage,
  isPathAllowedForWorkflowPreview,
} from "@/lib/workflow-item-preview";
import {
  buildHourlySeries,
  getShiftWindowForWorkDate,
  itemTouchesWindow,
} from "@/lib/performance-report";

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

  it("resolves inventory paths from nested source and designer batch copies", () => {
    const orderPath = "E:/Orders/Category";
    expect(normalizeInventoryPath("Batch A/photo.jpg")).toBe("Batch A/photo.jpg");
    expect(
      resolveInventoryPathFromFileLocation(
        orderPath,
        "E:/Orders/Category/Batch A/photo.jpg"
      )
    ).toBe("Batch A/photo.jpg");
    expect(
      resolveInventoryPathFromFileLocation(
        orderPath,
        "E:/Orders/Category/Abul Kalam_1474/Batch A/photo.jpg"
      )
    ).toBe("Batch A/photo.jpg");
    expect(getDesignerInventorySuffix("Abul Kalam_1474/Batch A/photo.jpg")).toBe("Batch A/photo.jpg");
    expect(
      inventoryPathsMatch("Batch A/photo.jpg", "Abul Kalam_1474/Batch A/photo.jpg", "designer")
    ).toBe(true);
    expect(
      inventoryPathsMatch("Batch A/photo.jpg", "_Need_QC/Batch A/photo.psd", "need_qc")
    ).toBe(true);
    expect(
      inventoryPathsMatch("Batch A/photo.jpg", "_QC_Done/Batch A/photo.psd", "ready_to_deliver")
    ).toBe(true);
    expect(extractInventoryRelativePath("_Need_QC/Batch A/photo.psd", "need_qc")).toBe(
      "Batch A/photo.psd"
    );
    expect(
      inventoryPathRefersToSameFile("Batch A/photo.jpg", "Batch A/photo.psd")
    ).toBe(true);
    expect(
      isInventorySourcePath(orderPath, "E:/Orders/Category/Batch A/photo.jpg")
    ).toBe(true);
    expect(
      isInventorySourcePath(orderPath, "E:/Orders/Category/Abul Kalam_1474/Batch A/photo.jpg")
    ).toBe(false);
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
    expect(formatEmployeeAssignment(employees[0], "qc")).toBe("Abul Kalam_1474_QC");
    expect(formatEmployeeAssignment(employees[1], "designer")).toBe("Md. Saydul Islam_1060");
    expect(formatEmployeeAssignment(employees[1], "qc")).toBe("Md. Saydul Islam_1060_QC");
    expect(formatEmployeeAssignment(employees[2], "designer")).toBe("Riaz Hossain_1429_Team Leader");
    expect(formatEmployeeAssignment(employees[2], "qc")).toBe("Riaz Hossain_1429_Team Leader");
  });

  it("allows designers and QC for either assignment role", () => {
    expect(canAssignEmployeeAs(employees[0], "designer")).toBe(true);
    expect(canAssignEmployeeAs(employees[0], "qc")).toBe(true);
    expect(canAssignEmployeeAs(employees[1], "designer")).toBe(true);
    expect(canAssignEmployeeAs(employees[1], "qc")).toBe(true);
    expect(canAssignEmployeeAs(employees[2], "designer")).toBe(true);
    expect(canAssignEmployeeAs(employees[2], "qc")).toBe(true);
    expect(
      canAssignEmployeeAs({ ...employees[0], isActive: false }, "designer")
    ).toBe(false);
  });

  it("resolves exact IDs and labels to canonical assignment names", () => {
    expect(resolveEmployeeAssignment(employees, "1474", "designer")).toBe("Abul Kalam_1474");
    expect(resolveEmployeeAssignment(employees, "1474", "qc")).toBe("Abul Kalam_1474_QC");
    expect(resolveEmployeeAssignment(employees, "md saydul islam_1060_qc", "qc")).toBe("Md. Saydul Islam_1060_QC");
    expect(resolveEmployeeAssignment(employees, "1429", "qc")).toBe("Riaz Hossain_1429_Team Leader");
    expect(resolveEmployeeAssignment(employees, "1060", "designer")).toBe("Md. Saydul Islam_1060");
  });

  it("maps admin, shift incharge, accounts, and employee login roles from designation", () => {
    expect(getLoginRoleForDesignation("Assistant Production Manager")).toBe("shift_incharge");
    expect(getLoginRoleForDesignation("Shift Operation Manager")).toBe("shift_incharge");
    expect(getLoginRoleForDesignation("Project Coordinator")).toBe("admin");
    expect(getLoginRoleForDesignation("Boss")).toBe("admin");
    expect(getLoginRoleForDesignation("Shift Incharge")).toBe("shift_incharge");
    expect(getLoginRoleForDesignation("Accounts")).toBe("accounts");
    expect(getLoginRoleForDesignation("Deputy Manager")).toBe("accounts");
    expect(getLoginRoleForDesignation("Graphic Designer")).toBe("employee");
    expect(getLoginRoleForDesignation("Jr. Graphic Designer")).toBe("employee");
    expect(getLoginRoleForDesignation("Sr. Graphic Designer")).toBe("employee");
    expect(getLoginRoleForDesignation("QC")).toBe("employee");
    expect(getLoginRoleForDesignation("Team Leader")).toBeNull();
    expect(getLoginRoleForDesignation("Production Trainer")).toBeNull();
  });

  it("does not allow Deputy Manager designation for designer or QC assignment", () => {
    expect(
      canAssignEmployeeAs(
        { name: "Abu Sayem", employeeId: "2057", designation: "Deputy Manager" },
        "designer"
      )
    ).toBe(false);
    expect(
      canAssignEmployeeAs(
        { name: "Abu Sayem", employeeId: "2057", designation: "Accounts" },
        "qc"
      )
    ).toBe(false);
  });

  it("includes seeded Accounts employee 2057 as Deputy Manager", () => {
    expect(findSeedEmployeeById("2057")).toEqual(
      expect.objectContaining({
        employeeId: "2057",
        name: "Abu Sayem",
        designation: "Deputy Manager",
      })
    );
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
      {
        name: "Fathul Ahmed Rakib",
        employeeId: "1074",
        designation: "Assistant Production Manager",
        isActive: true,
        joiningDate: null,
        bloodGroup: null,
        contactNumber: null,
        emergencyContactNumber: null,
        emergencyContactRelation: null,
        email: null,
        dateOfBirth: null,
        presentAddress: null,
      },
      {
        name: "Abul Kalam Updated",
        employeeId: "1474",
        designation: "Graphic Designer",
        isActive: true,
        joiningDate: null,
        bloodGroup: null,
        contactNumber: null,
        emergencyContactNumber: null,
        emergencyContactRelation: null,
        email: null,
        dateOfBirth: null,
        presentAddress: null,
      },
    ]);
  });

  it("parses profile columns and mixed date formats from roster CSV", () => {
    const rows = parseEmployeeCsv(
      [
        "Name,ID,Designation,Joining Date,Blood,Contact Number,Emergency Contact,,Email ID,Date of Birth,Present Address,,Serial,Name,ID,Designation,Joining Date",
        'Sakil Khan,1003,Shift Operation Manager,6-Jul-19,A+,01796746077,01776613492,Monther,sakilkhan7040@gmail.com,03-07-1999,"293 wapda, dhaka",,1,Muntasir Mehdi,1101,"Asst. Manager, Customer Support","24 May, 2022"',
        "Md. Shawon Khan,1036,QC,10-Aug-21,AB+,01726021215,01330142569,Father,ahomed7322@gmail.com,08-07-1994,147 nilamber,,,,,,",
      ].join("\n")
    );

    expect(rows).toHaveLength(2);
    expect(rows.some((row) => row.employeeId === "1101")).toBe(false);
    expect(rows[0]).toMatchObject({
      employeeId: "1003",
      designation: "Shift Operation Manager",
      bloodGroup: "A+",
      contactNumber: "01796746077",
      emergencyContactNumber: "01776613492",
      emergencyContactRelation: "Monther",
      email: "sakilkhan7040@gmail.com",
      presentAddress: "293 wapda, dhaka",
    });
    expect(rows[0].joiningDate?.toISOString()).toBe("2019-07-06T00:00:00.000Z");
    expect(rows[0].dateOfBirth?.toISOString()).toBe("1999-07-03T00:00:00.000Z");
    expect(rows[1].designation).toBe("QC");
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

describe("time tracking batches and variance", () => {
  it("computes production batch average from individual file durations", () => {
    const needQcAt = new Date("2026-01-01T23:20:00.000Z");
    const items = [
      { editDurationSeconds: 18 * 60, designerName: "test_designer_ID", needQcAt },
      { editDurationSeconds: 14 * 60, designerName: "test_designer_ID", needQcAt },
      { editDurationSeconds: 13 * 60, designerName: "test_designer_ID", needQcAt },
      { editDurationSeconds: 13 * 60, designerName: "test_designer_ID", needQcAt },
      { editDurationSeconds: 11 * 60, designerName: "test_designer_ID", needQcAt },
      { editDurationSeconds: 9 * 60, designerName: "test_designer_ID", needQcAt },
    ].map((row, index) => ({
      id: `f${index + 1}`,
      baseName: `test_image_${index + 1}`,
      rawFileName: `test_image_${index + 1}.tif`,
      qcName: null,
      qcDurationSeconds: null,
      qcInProgressAt: null,
      completedAt: null,
      finalQcAt: null,
      finalQcCompletedAt: null,
      durationInferred: false,
      status: "need_qc",
      hasFinalQc: false,
      ...row,
    }));

    const batches = computeBatchAverageMinutes(
      items,
      (item) => productionBatchKey(item.designerName, item.needQcAt),
      (item) => item.editDurationSeconds
    );

    const key = productionBatchKey("test_designer_ID", needQcAt)!;
    expect(batches.get(key)?.batchSize).toBe(6);
    expect(batches.get(key)?.averageMinutes).toBe(13);
  });

  it("computes QC2 minutes per file from each file Final Done to Complete QC2", () => {
    const finalQcAt = new Date("2026-01-01T22:00:00.000Z");
    const finalQcCompletedAt = new Date("2026-01-02T00:30:00.000Z");
    const items = Array.from({ length: 120 }, (_, index) => ({
      status: "completed",
      hasFinalQc: true,
      finalQcAt,
      finalQcCompletedAt,
      id: `f${index}`,
    }));

    const qc2 = computeQc2MinutesPerFile({
      items,
      totalImageCount: 120,
      readyToUploadAt: null,
    });

    // 150 minutes each file (not amortized across the batch)
    expect(qc2.minutesPerFile).toBe(150);
    expect(qc2.windowStart?.toISOString()).toBe(finalQcAt.toISOString());
    expect(qc2.windowEnd?.toISOString()).toBe(finalQcCompletedAt.toISOString());
  });

  it("averages per-file QC2 durations when files enter Final Done at different times", () => {
    const finalQcCompletedAt = new Date("2026-01-02T00:30:00.000Z");
    const items = Array.from({ length: 120 }, (_, index) => ({
      id: `f${index}`,
      status: "completed",
      hasFinalQc: true,
      finalQcCompletedAt,
      finalQcAt:
        index === 119
          ? new Date("2026-01-02T00:00:00.000Z")
          : new Date("2026-01-01T22:00:00.000Z"),
    }));

    const qc2 = computeQc2MinutesPerFile({
      items,
      totalImageCount: 120,
      readyToUploadAt: null,
    });

    // 119 × 150 min + 1 × 30 min => average 149
    expect(qc2.minutesPerFile).toBe(149);
    expect(qc2.windowStart?.toISOString()).toBe("2026-01-01T22:00:00.000Z");
    expect(qc2.windowEnd?.toISOString()).toBe(finalQcCompletedAt.toISOString());
  });

  it("returns null QC2 minutes until Complete QC2 is recorded", () => {
    const items = [
      {
        id: "a",
        status: "completed",
        hasFinalQc: true,
        finalQcAt: new Date("2026-01-01T22:00:00.000Z"),
        finalQcCompletedAt: null,
      },
    ];

    const qc2 = computeQc2MinutesPerFile({
      items,
      totalImageCount: 120,
      readyToUploadAt: null,
    });

    expect(qc2.minutesPerFile).toBeNull();
  });

  it("derives QC1 from QC In Progress to Completed when qcDurationSeconds was not stored", () => {
    const qcStarted = new Date("2026-01-01T23:48:00.000Z");
    const completedAt = new Date("2026-01-02T00:10:00.000Z");
    const item = {
      id: "img1",
      baseName: "test_image_1",
      rawFileName: "test_image_1.tif",
      designerName: "test_designer_ID",
      qcName: "test_qc_ID",
      editDurationSeconds: 14 * 60,
      qcDurationSeconds: null,
      qcInProgressAt: qcStarted,
      inQcAt: null,
      needQcAt: new Date("2026-01-01T23:20:00.000Z"),
      completedAt,
      finalQcAt: null,
      finalQcCompletedAt: null,
      durationInferred: false,
      status: "completed",
      hasFinalQc: false,
    };

    expect(resolveEffectiveQc1DurationSeconds(item)).toBe(22 * 60);

    const report = buildCategoryTimeReport({
      orderId: "order-1",
      folderName: "Order A - Retouch",
      imageCategory: "Retouch",
      totalImageCount: 1,
      target: {
        productionMinutesPerImage: 11,
        qcMinutesPerImage: 4,
        targetMinutesPerImage: 15,
      },
      readyToUploadAt: null,
      items: [item],
    });

    expect(report.files[0]?.allocatedQc1Minutes).toBe(22);
    expect(report.summary.averageQc1Minutes).toBe(22);
  });

  it("falls back to inQcAt for QC1 when qcInProgressAt is missing", () => {
    const inQcAt = new Date("2026-01-01T23:50:00.000Z");
    const completedAt = new Date("2026-01-02T00:00:00.000Z");
    const item = {
      id: "img1",
      baseName: "test_image_1",
      rawFileName: "test_image_1.tif",
      designerName: "test_designer_ID",
      qcName: "test_qc_ID",
      editDurationSeconds: 10 * 60,
      qcDurationSeconds: null,
      qcInProgressAt: null,
      inQcAt,
      needQcAt: new Date("2026-01-01T23:20:00.000Z"),
      completedAt,
      finalQcAt: null,
      finalQcCompletedAt: null,
      durationInferred: false,
      status: "completed",
      hasFinalQc: false,
    };

    expect(resolveEffectiveQc1DurationSeconds(item)).toBe(10 * 60);
  });

  it("derives QC1 for legacy final-QC rows when completedAt was not persisted", () => {
    const qcStarted = new Date("2026-01-01T23:40:00.000Z");
    const finalQcAt = new Date("2026-01-02T00:05:00.000Z");
    const item = {
      id: "img-final-qc",
      baseName: "test_image_final_qc",
      rawFileName: "test_image_final_qc.tif",
      designerName: "test_designer_ID",
      qcName: "test_qc_ID",
      editDurationSeconds: 10 * 60,
      qcDurationSeconds: null,
      qcInProgressAt: qcStarted,
      inQcAt: null,
      needQcAt: new Date("2026-01-01T23:20:00.000Z"),
      completedAt: null,
      finalQcAt,
      finalQcCompletedAt: new Date("2026-01-02T00:10:00.000Z"),
      durationInferred: false,
      status: "final_qc_completed",
      hasFinalQc: true,
    };

    expect(resolveEffectiveQc1DurationSeconds(item)).toBe(25 * 60);

    const report = buildCategoryTimeReport({
      orderId: "order-1",
      folderName: "Order A - Retouch",
      imageCategory: "Retouch",
      totalImageCount: 1,
      target: null,
      readyToUploadAt: null,
      items: [item],
    });

    expect(report.files[0]?.allocatedQc1Minutes).toBe(25);
    expect(report.summary.averageQc1Minutes).toBe(25);
    expect(report.qc1Batches).toHaveLength(1);
  });

  it("keeps live QC1 attempts incomplete until a completion event exists", () => {
    const qcStarted = new Date("2026-01-01T23:48:00.000Z");
    const now = new Date("2026-01-02T00:00:00.000Z");
    const item = {
      id: "img-live-qc",
      baseName: "test_image_live_qc",
      rawFileName: "test_image_live_qc.tif",
      designerName: "test_designer_ID",
      qcName: "test_qc_ID",
      editDurationSeconds: 10 * 60,
      qcDurationSeconds: null,
      qcInProgressAt: qcStarted,
      inQcAt: null,
      needQcAt: new Date("2026-01-01T23:20:00.000Z"),
      completedAt: null,
      finalQcAt: null,
      finalQcCompletedAt: null,
      durationInferred: false,
      status: "qc_in_progress",
      hasFinalQc: false,
    };

    expect(resolveEffectiveQc1DurationSeconds(item, now)).toBe(12 * 60);

    const report = buildCategoryTimeReport({
      orderId: "order-1",
      folderName: "Order A - Retouch",
      imageCategory: "Retouch",
      totalImageCount: 1,
      target: {
        productionMinutesPerImage: 11,
        qcMinutesPerImage: 4,
        targetMinutesPerImage: 15,
      },
      readyToUploadAt: null,
      now,
      items: [item],
    });

    expect(report.files[0]?.allocatedQc1Minutes).toBeNull();
    expect(report.files[0]?.allocatedQc2Minutes).toBeNull();
    expect(report.files[0]?.totalActualMinutes).toBe(10);
    expect(report.files[0]?.gapTotalMinutes).toBe(-5);
    expect(report.qc1Batches).toHaveLength(1);
    expect(report.summary.averageQc1Minutes).toBeNull();
    expect(report.summary.filesWithTotal).toBe(0);
    expect(report.summary.averageActualMinutes).toBeNull();
    expect(report.summary.averageTargetMinutes).toBe(15);
    expect(report.summary.averageGapMinutes).toBeNull();
  });

  it("exposes QC2 per-file minutes only after Complete QC2 and Final QC", () => {
    const finalQcAt = new Date("2026-01-01T22:00:00.000Z");
    const finalQcCompletedAt = new Date("2026-01-02T00:00:00.000Z");
    const item = {
      id: "img1",
      baseName: "test_image_1",
      rawFileName: "test_image_1.tif",
      designerName: "test_designer_ID",
      qcName: "test_qc_ID",
      editDurationSeconds: 10 * 60,
      qcDurationSeconds: 5 * 60,
      qcInProgressAt: new Date("2026-01-01T21:00:00.000Z"),
      inQcAt: null,
      needQcAt: new Date("2026-01-01T20:00:00.000Z"),
      completedAt: new Date("2026-01-01T21:05:00.000Z"),
      finalQcAt,
      finalQcCompletedAt: null,
      durationInferred: false,
      status: "completed",
      hasFinalQc: true,
    };

    const beforeReady = buildCategoryTimeReport({
      orderId: "order-1",
      folderName: "Order A - Retouch",
      imageCategory: "Retouch",
      totalImageCount: 1,
      target: null,
      readyToUploadAt: null,
      items: [item],
    });
    expect(beforeReady.files[0]?.allocatedQc2Minutes).toBeNull();
    expect(beforeReady.summary.averageQc2Minutes).toBeNull();

    const afterCompleteQc2 = buildCategoryTimeReport({
      orderId: "order-1",
      folderName: "Order A - Retouch",
      imageCategory: "Retouch",
      totalImageCount: 1,
      target: null,
      readyToUploadAt: null,
      items: [{ ...item, finalQcCompletedAt }],
    });
    expect(afterCompleteQc2.files[0]?.allocatedQc2Minutes).toBe(120);
    expect(afterCompleteQc2.summary.averageQc2Minutes).toBe(120);
  });

  it("builds file variance using batch averages and client target", () => {
    const needQcAt = new Date("2026-01-01T23:20:00.000Z");
    const completedAt = new Date("2026-01-02T00:10:00.000Z");
    const finalQcCompletedAt = new Date("2026-01-02T00:30:00.000Z");
    const report = buildCategoryTimeReport({
      orderId: "order-1",
      folderName: "Order A - Retouch",
      imageCategory: "Retouch",
      totalImageCount: 2,
      target: {
        productionMinutesPerImage: 11,
        qcMinutesPerImage: 4,
        targetMinutesPerImage: 15,
      },
      readyToUploadAt: null,
      items: [
        {
          id: "img2",
          baseName: "test_image_2",
          rawFileName: "test_image_2.tif",
          designerName: "test_designer_ID",
          qcName: "test_qc_ID",
          editDurationSeconds: 14 * 60,
          qcDurationSeconds: 2 * 60,
          qcInProgressAt: null,
          needQcAt,
          completedAt,
          finalQcAt: new Date("2026-01-01T22:00:00.000Z"),
          finalQcCompletedAt,
          durationInferred: false,
          status: "completed",
          hasFinalQc: true,
        },
        {
          id: "img2b",
          baseName: "test_image_2b",
          rawFileName: "test_image_2b.tif",
          designerName: "other_designer",
          qcName: "test_qc_ID",
          editDurationSeconds: 12 * 60,
          qcDurationSeconds: 3 * 60,
          qcInProgressAt: null,
          needQcAt: new Date("2026-01-01T23:00:00.000Z"),
          completedAt,
          finalQcAt: new Date("2026-01-01T22:00:00.000Z"),
          finalQcCompletedAt,
          durationInferred: false,
          status: "completed",
          hasFinalQc: true,
        },
      ],
    });

    const img2 = report.files.find((file) => file.workflowItemId === "img2");
    expect(img2?.allocatedProductionMinutes).toBe(14);
    expect(img2?.allocatedQc1Minutes).toBe(2);
    expect(img2?.allocatedQc2Minutes).toBe(150);
    expect(img2?.totalActualMinutes).toBe(166);
    expect(img2?.gapTotalMinutes).toBe(151);
    expect(report.summary.averageProductionMinutes).toBe(13);
    expect(report.summary.averageQc1Minutes).toBe(2.5);
    expect(report.summary.averageQc2Minutes).toBe(150);
    // Per-file QC stage = QC1 + QC2; average across files.
    expect(report.summary.averageQcMinutes).toBe(152.5);
    expect(report.summary.averageQcGapMinutes).toBe(148.5);
    expect(report.summary.averageActualMinutes).toBe(165.5);
  });

  it("allocates shared production batch and sub-batch minutes across concurrent files", () => {
    const inProgressAt = new Date("2026-07-13T10:00:00.000Z");
    const report = buildCategoryTimeReport({
      orderId: "batch-order",
      folderName: "Batch Order",
      imageCategory: "Retouch",
      totalImageCount: 5,
      target: null,
      readyToUploadAt: null,
      items: [
        ...Array.from({ length: 2 }, (_, index) => ({
          id: `early-${index}`,
          baseName: `early_${index}`,
          rawFileName: `early_${index}.tif`,
          designerName: "Designer A",
          qcName: null,
          editDurationSeconds: null,
          qcDurationSeconds: null,
          inProgressAt,
          needQcAt: new Date("2026-07-13T10:20:00.000Z"),
          qcInProgressAt: null,
          completedAt: null,
          finalQcAt: null,
          finalQcCompletedAt: null,
          durationInferred: false,
          status: "need_qc",
          hasFinalQc: false,
          shiftId: "shift-a",
        })),
        ...Array.from({ length: 3 }, (_, index) => ({
          id: `late-${index}`,
          baseName: `late_${index}`,
          rawFileName: `late_${index}.tif`,
          designerName: "Designer A",
          qcName: null,
          editDurationSeconds: null,
          qcDurationSeconds: null,
          inProgressAt,
          needQcAt: new Date("2026-07-13T10:50:00.000Z"),
          qcInProgressAt: null,
          completedAt: null,
          finalQcAt: null,
          finalQcCompletedAt: null,
          durationInferred: false,
          status: "need_qc",
          hasFinalQc: false,
          shiftId: "shift-a",
        })),
      ],
    });

    // Sub-batch 1: 20 min / 2 = 10. Sub-batch 2: 30 min / 3 = 10.
    expect(report.files.filter((f) => f.workflowItemId.startsWith("early-")).every((f) => f.allocatedProductionMinutes === 10)).toBe(true);
    expect(report.files.filter((f) => f.workflowItemId.startsWith("late-")).every((f) => f.allocatedProductionMinutes === 10)).toBe(true);
    expect(report.summary.averageProductionMinutes).toBe(10);
  });

  it("falls back to milestone production time when transition attempts are incomplete", () => {
    const inProgressAt = new Date("2026-07-13T10:00:00.000Z");
    const needQcAt = new Date("2026-07-13T10:18:00.000Z");
    const report = buildCategoryTimeReport({
      orderId: "incomplete-transitions",
      folderName: "Incomplete Transitions",
      imageCategory: null,
      totalImageCount: 1,
      target: null,
      readyToUploadAt: null,
      items: [
        {
          id: "shadowed",
          baseName: "shadowed",
          rawFileName: "shadowed.tif",
          designerName: "Designer A",
          qcName: null,
          editDurationSeconds: 18 * 60,
          qcDurationSeconds: null,
          inProgressAt,
          needQcAt,
          qcInProgressAt: null,
          completedAt: null,
          finalQcAt: null,
          finalQcCompletedAt: null,
          durationInferred: false,
          status: "need_qc",
          hasFinalQc: false,
          stageAttempts: [
            {
              workflowItemId: "shadowed",
              stage: "production",
              attemptNumber: 1,
              correctionCycle: 0,
              employeeName: "Designer A",
              shiftId: "shift-a",
              startedAt: inProgressAt,
              completedAt: null,
              completionStatus: null,
            },
          ],
        },
      ],
    });

    expect(report.files[0]?.allocatedProductionMinutes).toBe(18);
  });

  it("sums QC1 pause/resume segments around Need Correction and keeps production cycles additive", () => {
    const report = buildCategoryTimeReport({
      orderId: "pause-resume",
      folderName: "Pause Resume",
      imageCategory: null,
      totalImageCount: 1,
      target: null,
      readyToUploadAt: null,
      items: [
        {
          id: "paused",
          baseName: "paused",
          rawFileName: "paused.tif",
          designerName: "Designer A",
          qcName: "QC A",
          editDurationSeconds: null,
          qcDurationSeconds: null,
          inProgressAt: null,
          qcInProgressAt: null,
          inQcAt: null,
          needQcAt: null,
          completedAt: null,
          finalQcAt: null,
          finalQcCompletedAt: null,
          durationInferred: false,
          status: "completed",
          hasFinalQc: false,
          correctionCount: 1,
          stageAttempts: [
            {
              workflowItemId: "paused",
              stage: "production",
              attemptNumber: 1,
              correctionCycle: 0,
              employeeName: "Designer A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:00:00.000Z"),
              completedAt: new Date("2026-07-13T10:12:00.000Z"),
              completionStatus: "need_qc",
            },
            {
              workflowItemId: "paused",
              stage: "production",
              attemptNumber: 2,
              correctionCycle: 1,
              employeeName: "Designer A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:30:00.000Z"),
              completedAt: new Date("2026-07-13T10:36:00.000Z"),
              completionStatus: "need_qc",
            },
            {
              workflowItemId: "paused",
              stage: "qc1",
              attemptNumber: 1,
              correctionCycle: 0,
              employeeName: "QC A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:12:00.000Z"),
              completedAt: new Date("2026-07-13T10:18:00.000Z"),
              completionStatus: "rejected",
            },
            {
              workflowItemId: "paused",
              stage: "qc1",
              attemptNumber: 2,
              correctionCycle: 1,
              employeeName: "QC A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:36:00.000Z"),
              completedAt: new Date("2026-07-13T10:40:00.000Z"),
              completionStatus: "approved",
            },
          ],
        },
      ],
    });

    const file = report.files[0]!;
    expect(file.productionAttempts.map((a) => a.minutes)).toEqual([12, 6]);
    expect(file.productionAttempts[1]?.isCorrection).toBe(true);
    expect(file.qc1Attempts.map((a) => a.minutes)).toEqual([6, 4]);
    expect(file.allocatedProductionMinutes).toBe(18);
    expect(file.allocatedQc1Minutes).toBe(10);
    expect(file.correctionCount).toBe(1);
  });

  it("sums partial stage minutes into total when QC stages are incomplete", () => {
    expect(
      computeFileTotalActualMinutes({
        allocatedProductionMinutes: 12,
        allocatedQc1Minutes: null,
        allocatedQc2Minutes: null,
      })
    ).toBe(12);
    expect(
      computeFileTotalActualMinutes({
        allocatedProductionMinutes: 12,
        allocatedQc1Minutes: 5,
        allocatedQc2Minutes: null,
      })
    ).toBe(17);
  });

  it("preserves correction production and QC1 attempts as separate displayed durations", () => {
    const report = buildCategoryTimeReport({
      orderId: "correction-order",
      folderName: "Correction Order",
      imageCategory: "Retouch",
      totalImageCount: 1,
      target: null,
      readyToUploadAt: null,
      items: [
        {
          id: "corrected-file",
          baseName: "corrected",
          rawFileName: "corrected.tif",
          designerName: "Designer A",
          qcName: "QC A",
          editDurationSeconds: null,
          qcDurationSeconds: null,
          inProgressAt: null,
          qcInProgressAt: null,
          inQcAt: null,
          needQcAt: null,
          completedAt: null,
          finalQcAt: null,
          finalQcCompletedAt: null,
          durationInferred: false,
          status: "completed",
          hasFinalQc: false,
          shiftId: "shift-a",
          correctionCount: 1,
          stageAttempts: [
            {
              workflowItemId: "corrected-file",
              stage: "production",
              attemptNumber: 1,
              correctionCycle: 0,
              employeeName: "Designer A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:00:00.000Z"),
              completedAt: new Date("2026-07-13T10:10:00.000Z"),
              completionStatus: "need_qc",
            },
            {
              workflowItemId: "corrected-file",
              stage: "production",
              attemptNumber: 2,
              correctionCycle: 1,
              employeeName: "Designer A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:20:00.000Z"),
              completedAt: new Date("2026-07-13T10:25:00.000Z"),
              completionStatus: "need_qc",
            },
            {
              workflowItemId: "corrected-file",
              stage: "qc1",
              attemptNumber: 1,
              correctionCycle: 0,
              employeeName: "QC A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:10:00.000Z"),
              completedAt: new Date("2026-07-13T10:14:00.000Z"),
              completionStatus: "rejected",
            },
            {
              workflowItemId: "corrected-file",
              stage: "qc1",
              attemptNumber: 2,
              correctionCycle: 1,
              employeeName: "QC A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:25:00.000Z"),
              completedAt: new Date("2026-07-13T10:32:00.000Z"),
              completionStatus: "reverted",
            },
            {
              workflowItemId: "corrected-file",
              stage: "qc1",
              attemptNumber: 3,
              correctionCycle: 1,
              employeeName: "QC A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:35:00.000Z"),
              completedAt: new Date("2026-07-13T10:38:00.000Z"),
              completionStatus: "approved",
            },
          ],
        },
      ],
    });

    const file = report.files[0]!;
    expect(file.correctionCount).toBe(1);
    expect(file.productionAttempts.map((attempt) => attempt.minutes)).toEqual([10, 5]);
    expect(file.productionAttempts.map((attempt) => attempt.isCorrection)).toEqual([false, true]);
    expect(file.qc1Attempts.map((attempt) => attempt.minutes)).toEqual([4, 3]);
    expect(file.allocatedProductionMinutes).toBe(15);
    expect(file.allocatedQc1Minutes).toBe(7);
  });

  it("discards unfinished production reverts and completed QC revert spans", () => {
    const report = buildCategoryTimeReport({
      orderId: "revert-order",
      folderName: "Revert Order",
      imageCategory: null,
      totalImageCount: 1,
      target: null,
      readyToUploadAt: null,
      items: [
        {
          id: "reverted-file",
          baseName: "reverted",
          rawFileName: "reverted.tif",
          designerName: "Designer A",
          qcName: "QC A",
          editDurationSeconds: null,
          qcDurationSeconds: null,
          inProgressAt: null,
          qcInProgressAt: null,
          inQcAt: null,
          needQcAt: null,
          completedAt: null,
          finalQcAt: null,
          finalQcCompletedAt: null,
          durationInferred: false,
          status: "completed",
          hasFinalQc: false,
          correctionCount: 0,
          stageAttempts: [
            {
              workflowItemId: "reverted-file",
              stage: "production",
              attemptNumber: 1,
              employeeName: "Designer A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:00:00.000Z"),
              completedAt: null,
              completionStatus: null,
            },
            {
              workflowItemId: "reverted-file",
              stage: "production",
              attemptNumber: 2,
              employeeName: "Designer A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:20:00.000Z"),
              completedAt: new Date("2026-07-13T10:25:00.000Z"),
              completionStatus: "need_qc",
            },
            {
              workflowItemId: "reverted-file",
              stage: "qc1",
              attemptNumber: 1,
              employeeName: "QC A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:25:00.000Z"),
              completedAt: new Date("2026-07-13T10:35:00.000Z"),
              completionStatus: "reverted",
            },
            {
              workflowItemId: "reverted-file",
              stage: "qc1",
              attemptNumber: 2,
              employeeName: "QC A",
              shiftId: "shift-a",
              startedAt: new Date("2026-07-13T10:40:00.000Z"),
              completedAt: new Date("2026-07-13T10:43:00.000Z"),
              completionStatus: "approved",
            },
          ],
        },
      ],
    });

    expect(report.files[0]?.productionAttempts.map((attempt) => attempt.minutes)).toEqual([5]);
    expect(report.files[0]?.qc1Attempts.map((attempt) => attempt.minutes)).toEqual([3]);
    expect(report.files[0]?.correctionCount).toBe(0);
  });

  it("sorts timed files before files without recorded timing", () => {
    const sorted = sortFileTimeBreakdowns([
      {
        workflowItemId: "a",
        baseName: "alpha",
        rawFileName: "alpha.jpg",
        status: "in_progress",
        designerName: null,
        qcName: null,
        reliable: true,
        productionBatchKey: null,
        productionBatchSize: 0,
        qc1BatchKey: null,
        qc1BatchSize: 0,
        correctionCount: 0,
        productionAttempts: [],
        qc1Attempts: [],
        rawProductionMinutes: null,
        rawQc1Minutes: null,
        rawQc2Minutes: null,
        allocatedProductionMinutes: null,
        allocatedQc1Minutes: null,
        allocatedQc2Minutes: null,
        totalActualMinutes: null,
        targetProductionMinutes: null,
        targetQcMinutes: null,
        targetTotalMinutes: null,
        gapProductionMinutes: null,
        gapQcMinutes: null,
        gapTotalMinutes: null,
      },
      {
        workflowItemId: "b",
        baseName: "beta",
        rawFileName: "beta.jpg",
        status: "completed",
        designerName: "d",
        qcName: "q",
        reliable: true,
        productionBatchKey: null,
        productionBatchSize: 1,
        qc1BatchKey: null,
        qc1BatchSize: 1,
        correctionCount: 0,
        productionAttempts: [{ attemptNumber: 1, minutes: 10, batchSize: 1, isCorrection: false }],
        qc1Attempts: [{ attemptNumber: 1, minutes: 4, batchSize: 1, isCorrection: false }],
        rawProductionMinutes: 10,
        rawQc1Minutes: 4,
        rawQc2Minutes: null,
        allocatedProductionMinutes: 10,
        allocatedQc1Minutes: 4,
        allocatedQc2Minutes: null,
        totalActualMinutes: 14,
        targetProductionMinutes: 11,
        targetQcMinutes: 4,
        targetTotalMinutes: 15,
        gapProductionMinutes: -1,
        gapQcMinutes: 0,
        gapTotalMinutes: -1,
      },
    ]);
    expect(sorted[0]?.workflowItemId).toBe("b");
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

  it("keeps need_correction authoritative while a correction copy remains", () => {
    const item = {
      baseName: "photo",
      inventoryRelativePath: "photo.jpg",
      rawRelativePath: "photo.jpg",
      status: "need_correction",
      designerName: "Abul Kalam_1474",
      qcName: "QC_1",
    };
    const located = [
      {
        relativePath: "_Need_Correction/photo.psd",
        fileName: "photo.psd",
        baseName: "photo",
        kind: "need_correction" as const,
        rootFolder: "_Need_Correction",
      },
      {
        relativePath: "Abul Kalam_1474/photo.psd",
        fileName: "photo.psd",
        baseName: "photo",
        kind: "designer" as const,
        rootFolder: "Abul Kalam_1474",
      },
    ];
    expect(findBestLocationForItem(item, located)?.kind).toBe("need_correction");
  });

  it("uses order root when it is the only copy", () => {
    const picked = pickAuthoritativeFileLocation([{ kind: "root", path: "photo.jpg" }]);
    expect(picked?.kind).toBe("root");
  });
});

describe("correction workflow helpers", () => {
  it("enriches correction logs with the initial designer from the first correction", () => {
    const enriched = enrichCorrectionLogsWithFirstEditBy([
      { workflowItemId: "w1", designerName: "Designer A", correctionNumber: 2 },
      { workflowItemId: "w1", designerName: "Designer B", correctionNumber: 1 },
    ]);
    expect(enriched.find((row) => row.correctionNumber === 1)?.firstEditByDesigner).toBe("Designer B");
    expect(enriched.find((row) => row.correctionNumber === 2)?.firstEditByDesigner).toBe("Designer B");
  });

  it("computes folder duration from correction timestamps", () => {
    const started = new Date("2026-07-13T08:00:00.000Z");
    const pickedUp = new Date("2026-07-13T08:15:00.000Z");
    expect(computeCorrectionElapsedSeconds(started, pickedUp)).toBe(900);
    expect(
      resolveCorrectionFolderDurationSeconds({
        occurredAt: started,
        reclaimedAt: pickedUp,
        correctionFolderDurationSeconds: null,
      })
    ).toBe(900);
  });

  it("enriches correction history rows with resolved folder duration", () => {
    const enriched = enrichCorrectionLogsForHistory([
      {
        workflowItemId: "w1",
        designerName: "Designer A",
        correctionNumber: 1,
        occurredAt: new Date("2026-07-13T08:00:00.000Z"),
        reclaimedAt: new Date("2026-07-13T08:10:00.000Z"),
        correctionFolderDurationSeconds: null,
        correctionDurationSeconds: null,
      },
    ]);
    expect(enriched[0]?.correctionFolderDurationSeconds).toBe(600);
  });
});

describe("performance", () => {
  it("uses order average time for development editing pace status", () => {
    expect(evaluateEditingPaceStatus(8, 8.5)).toBe("slow");
    expect(evaluateEditingPaceStatus(8, 7)).toBe("active");
    expect(evaluateEditingPaceStatus(8, 6)).toBe("pro_active");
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
    expect(isCategoryFinalQcComplete(items, 3)).toBe(false);
    expect(
      isCategoryFinalQcComplete([
        { status: "completed", hasFinalQc: true },
        { status: "completed", hasFinalQc: true },
      ], 2)
    ).toBe(true);
  });

  it("excludes reference files from QC progress and completion gates", () => {
    const items = [
      { status: "completed", hasFinalQc: false },
      { status: "not_started", hasFinalQc: false, isReference: true },
      { status: "in_progress", hasFinalQc: false },
    ];
    // totalImageCount already excludes the reference file
    expect(computeCategoryQcProgress(items, 2)).toBe(50);
    expect(isCategoryQcComplete(items, 2)).toBe(false);
    expect(
      isCategoryQcComplete(
        [
          { status: "completed", hasFinalQc: false },
          { status: "completed", hasFinalQc: false },
          { status: "not_started", hasFinalQc: false, isReference: true },
        ],
        2
      )
    ).toBe(true);
  });

  it("marks category production closed at 100% QC and main order closed after ready to upload", () => {
    const items = [
      { status: "completed", hasFinalQc: false },
      { status: "completed", hasFinalQc: false },
    ];
    expect(isCategoryProductionClosed(items, 2)).toBe(true);
    expect(isCategoryProductionClosed(items, 2, "in_progress")).toBe(true);
    expect(isMainOrderClosed("ready_to_upload")).toBe(true);
    expect(isMainOrderClosed("final_qc")).toBe(false);

    const categoryDisplay = computeCategoryDisplayStatus(items, 2, "qc_done");
    expect(categoryDisplay.productionClosed).toBe(true);

    const mainDisplay = computeMainOrderDisplayStatus("ready_to_upload", [
      { ...categoryDisplay, totalImageCount: 2 },
    ]);
    expect(mainDisplay.readyToUpload).toBe(true);
    expect(mainDisplay.badges).toContain("Closed");
    expect(mainDisplay.badges).toContain("Ready To Upload");
  });

  it("requires per-file QC2 completion before showing Final QC Completed", () => {
    const reopenedDisplay = computeCategoryDisplayStatus(
      [{ status: "completed", hasFinalQc: false }],
      1,
      "final_qc_completed"
    );
    expect(reopenedDisplay.finalQcCompleted).toBe(false);
    expect(reopenedDisplay.primary).toBe("qc_done");

    const completedDisplay = computeCategoryDisplayStatus(
      [{ status: "final_qc_completed", hasFinalQc: true }],
      1,
      "final_qc_completed"
    );
    expect(completedDisplay.finalQcCompleted).toBe(true);
    expect(completedDisplay.primary).toBe("final_qc_completed");

    const mainDisplay = computeMainOrderDisplayStatus("final_qc_completed", [
      { ...completedDisplay, totalImageCount: 1 },
    ]);
    expect(mainDisplay.allFinalQcCompleted).toBe(true);
    expect(mainDisplay.primary).toBe("final_qc_completed");
  });
});

describe("shift window and overtime split", () => {
  it("computes morning shift window on same calendar day", () => {
    const now = new Date(2026, 6, 6, 10, 30, 0);
    const window = getShiftWindow(now, { id: "a", name: "Morning", startHour: 7, endHour: 15 });
    expect(window.windowStart.getHours()).toBe(7);
    expect(window.windowEnd.getHours()).toBe(15);
    expect(window.workDate).toBe("2026-07-06");
  });

  it("splits production segment at scheduled end for OT seconds only", () => {
    const segmentStart = new Date(2026, 6, 6, 14, 0, 0);
    const segmentEnd = new Date(2026, 6, 6, 15, 30, 0);
    const scheduledEnd = new Date(2026, 6, 6, 15, 0, 0);
    expect(overtimeSecondsAfterScheduledEnd(segmentStart, segmentEnd, scheduledEnd)).toBe(30 * 60);
    expect(overtimeSecondsAfterScheduledEnd(segmentStart, scheduledEnd, scheduledEnd)).toBe(0);
  });

  it("overlapSeconds returns zero when ranges do not intersect", () => {
    const a = new Date(2026, 6, 6, 7, 0, 0);
    const b = new Date(2026, 6, 6, 8, 0, 0);
    const c = new Date(2026, 6, 6, 9, 0, 0);
    const d = new Date(2026, 6, 6, 10, 0, 0);
    expect(overlapSeconds(a, b, c, d)).toBe(0);
    expect(overlapSeconds(a, d, b, c)).toBe(3600);
  });

  it("getPreviousShiftWindow ends where current window starts", () => {
    const now = new Date(2026, 6, 6, 10, 0, 0);
    const current = getShiftWindow(now, { id: "a", name: "Morning", startHour: 7, endHour: 15 });
    const previous = getPreviousShiftWindow(current, [
      { id: "a", name: "Morning", startHour: 7, endHour: 15 },
      { id: "b", name: "Night", startHour: 23, endHour: 7 },
    ]);
    expect(previous.windowEnd.getTime()).toBeLessThanOrEqual(current.windowStart.getTime() + 1000);
  });
});

describe("weekly-shift-roster-import", () => {
  const sampleHeader = "Week 28_2026 (06 July 2026 to 10 July 2026),,,,,\n";
  const sampleRows =
    "Shift - A,Shift - B,Shift - C\nName,ID No,Name,ID No,Name,ID No\nMd. Mizanur Rahman Riyad,1032,Raju Ahmed,1028,Sakil Khan,1003\n";

  it("parses week metadata from CSV header", () => {
    const meta = parseWeekMetaFromCsv(sampleHeader + sampleRows);
    expect(meta.weekLabel).toBe("28_2026");
    expect(meta.weekDates).toEqual([
      "2026-07-06",
      "2026-07-07",
      "2026-07-08",
      "2026-07-09",
      "2026-07-10",
      "2026-07-11",
      "2026-07-12",
    ]);
  });

  it("normalizes roster weeks to Monday through Sunday", () => {
    const extendedHeader = "Week 28_2026 (06 July 2026 to 11 July 2026),,,,,\n";
    const meta = parseWeekMetaFromCsv(extendedHeader + sampleRows);

    expect(meta.weekDates).toEqual([
      "2026-07-06",
      "2026-07-07",
      "2026-07-08",
      "2026-07-09",
      "2026-07-10",
      "2026-07-11",
      "2026-07-12",
    ]);
  });

  it("parses employees from shift columns", () => {
    const roster = parseRosterCsv(sampleHeader + sampleRows);
    expect(roster).toHaveLength(3);
    expect(roster.find((e) => e.employeeId === "1032")?.shiftCode).toBe("A");
    expect(roster.find((e) => e.employeeId === "1028")?.shiftCode).toBe("B");
    expect(roster.find((e) => e.employeeId === "1003")?.shiftCode).toBe("C");
  });

  it("parses exported roster CSVs with a leading blank column", () => {
    const shiftedCsv =
      ",Week 29_2026 (13 July 2026 to 19 July 2026),,,,,\n" +
      ",Shift - A,,Shift - B,,Shift - C,\n" +
      ",Name,ID No,Name,ID No,Name,ID No\n" +
      ",Md. Imran Shikdar Niloy,1086,Sakil Khan,1003,Md. Mizanur Rahman Riyad,1032\n";

    const meta = parseWeekMetaFromCsv(shiftedCsv);
    const roster = parseRosterCsv(shiftedCsv);

    expect(meta.weekLabel).toBe("29_2026");
    expect(meta.weekDates).toEqual([
      "2026-07-13",
      "2026-07-14",
      "2026-07-15",
      "2026-07-16",
      "2026-07-17",
      "2026-07-18",
      "2026-07-19",
    ]);
    expect(roster).toHaveLength(3);
    expect(roster.find((e) => e.employeeId === "1086")?.shiftCode).toBe("A");
    expect(roster.find((e) => e.employeeId === "1003")?.shiftCode).toBe("B");
    expect(roster.find((e) => e.employeeId === "1032")?.shiftCode).toBe("C");
  });

  it("promotes the uploaded next roster week when today enters its Monday-Sunday range", async () => {
    const findFirst = vi.fn(async ({ where }: { where: { weekLabel?: { in: string[] } } }) => {
      const labels = where.weekLabel?.in ?? [];
      return labels.includes("29_2026") ? { weekLabel: "29_2026" } : null;
    });

    const label = await resolveActiveRosterWeekLabel(
      { weeklyShiftAssignment: { findFirst } } as never,
      { activeWeekLabel: "28_2026", nextWeekLabel: "29_2026" },
      new Date("2026-07-13T10:00:00+06:00")
    );

    expect(label).toBe("29_2026");
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ weekLabel: { in: ["29_2026", "28_2026"] } }),
      })
    );
  });

  it("maps wall-clock hour to shift code", () => {
    expect(shiftCodeFromHour(8)).toBe("A");
    expect(shiftCodeFromHour(16)).toBe("B");
    expect(shiftCodeFromHour(23)).toBe("C");
  });

  it("derives current-day roster rows across the full Monday-Sunday week", () => {
    const rows = [
      {
        employeeId: "1001",
        shiftCode: "A",
        shiftStartAt: new Date("2026-07-13T07:00:00+06:00"),
        shiftEndAt: new Date("2026-07-13T15:00:00+06:00"),
        weekStart: new Date("2026-07-13T00:00:00+06:00"),
        weekEnd: new Date("2026-07-19T23:59:59.999+06:00"),
      },
    ];
    const sundayMorning = new Date("2026-07-19T08:00:00+06:00");
    const resolvedRows = resolveRosterOnDutyRowsForDate(rows, sundayMorning);

    expect(countRosterOnDuty(resolvedRows, sundayMorning)).toBe(1);
    expect(resolvedRows[0]?.shiftStartAt.toISOString()).toBe(
      new Date("2026-07-19T07:00:00+06:00").toISOString()
    );
  });

  it("counts on-duty roster after midnight during overnight Shift C", () => {
    const rows = [
      {
        employeeId: "1001",
        shiftCode: "C",
        shiftStartAt: new Date("2026-07-07T23:00:00+06:00"),
        shiftEndAt: new Date("2026-07-08T07:00:00+06:00"),
      },
      {
        employeeId: "1002",
        shiftCode: "C",
        shiftStartAt: new Date("2026-07-07T23:00:00+06:00"),
        shiftEndAt: new Date("2026-07-08T07:00:00+06:00"),
      },
    ];
    const duringShift = new Date("2026-07-08T03:13:00+06:00");
    expect(countRosterOnDuty(rows, duringShift)).toBe(2);

    const beforeShift = new Date("2026-07-07T22:30:00+06:00");
    expect(countRosterOnDuty(rows, beforeShift)).toBe(0);
  });

  it("builds aligned roster grid rows across shifts", () => {
    const byShift = {
      A: buildShiftColumnCells([
        { employeeId: "1001", employeeName: "Alice", sourceNote: null, designation: "Graphic Designer" },
      ]),
      B: buildShiftColumnCells([
        { employeeId: "2001", employeeName: "Bob", sourceNote: "Shift change note", designation: "QC" },
      ]),
      C: buildShiftColumnCells([]),
    };
    const rows = buildRosterGridRows(byShift);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.[0]).toEqual({ kind: "employee", name: "Alice", employeeId: "1001" });
    expect(rows[0]?.[1]).toEqual({ kind: "note", text: "Shift change note" });
    expect(rows[1]?.[1]).toEqual({ kind: "employee", name: "Bob", employeeId: "2001" });
  });

  it("sorts roster column by incharge, team leader, qc, then designers", () => {
    const cells = buildShiftColumnCells([
      { employeeId: "1004", employeeName: "Designer", sourceNote: null, designation: "Graphic Designer" },
      { employeeId: "1003", employeeName: "QC User", sourceNote: null, designation: "QC" },
      { employeeId: "1002", employeeName: "Leader", sourceNote: null, designation: "Team Leader" },
      { employeeId: "1001", employeeName: "Incharge", sourceNote: null, designation: "Shift Incharge" },
    ]);
    expect(cells.map((c) => (c.kind === "employee" ? c.employeeId : null))).toEqual([
      "1001",
      "1002",
      "1003",
      "1004",
    ]);
  });

  it("groups roster employees into designation sections with counts", () => {
    const sections = buildShiftColumnSections([
      { employeeId: "1004", employeeName: "Designer", sourceNote: null, designation: "Graphic Designer" },
      { employeeId: "1003", employeeName: "QC User", sourceNote: null, designation: "QC" },
      { employeeId: "1002", employeeName: "Leader", sourceNote: null, designation: "Team Leader" },
      { employeeId: "1001", employeeName: "Incharge", sourceNote: null, designation: "Shift Incharge" },
    ]);
    expect(sections.map((s) => [s.label, s.count])).toEqual([
      ["Shift Incharge", 1],
      ["Team Leader", 1],
      ["QC", 1],
      ["Designer", 1],
    ]);
  });
});

describe("workflow-item-timeline", () => {
  const baseInput = {
    id: "item-1",
    baseName: "photo",
    rawFileName: "photo.jpg",
    needQcFileName: null,
    completedFileName: null,
    rawRelativePath: "photo.jpg",
    status: "in_progress",
    hasFinalQc: false,
    finalQcAt: null,
    finalQcCompletedAt: null,
    finalQcFileName: null,
    claimedAt: null,
    inProgressAt: new Date("2026-07-06T08:00:00.000Z"),
    needQcAt: null,
    inQcAt: null,
    qcInProgressAt: null,
    completedAt: null,
    wrongFolderAt: null,
    order: {
      folderPath: "D:\\Orders\\CategoryA",
      finalDonePath: null,
      registeredAt: new Date("2026-07-06T07:00:00.000Z"),
    },
    fileEvents: [
      {
        eventType: "in_progress",
        filePath: "D:\\Orders\\CategoryA\\Designer_1001\\photo.jpg",
        fromPath: null,
        toPath: null,
        occurredAt: new Date("2026-07-06T08:00:00.000Z"),
      },
    ],
    fileInstances: [
      {
        relativePath: "Designer_1001/photo.jpg",
        folderType: "designer",
        detectedAt: new Date("2026-07-06T08:00:00.000Z"),
      },
    ],
    revertLogs: [],
    correctionLogs: [],
  };

  it("resolves current path from latest file event", () => {
    const resolved = resolveWorkflowItemCurrentPath({
      orderFolderPath: baseInput.order.folderPath,
      finalDonePath: null,
      rawRelativePath: baseInput.rawRelativePath,
      rawFileName: baseInput.rawFileName,
      hasFinalQc: false,
      finalQcFileName: null,
      fileInstances: baseInput.fileInstances,
      fileEvents: baseInput.fileEvents,
    });
    expect(resolved.fullPath).toBe("D:\\Orders\\CategoryA\\Designer_1001\\photo.jpg");
  });

  it("falls back to designer folder when in_progress has no events/instances", () => {
    const resolved = resolveWorkflowItemCurrentPath({
      orderFolderPath: "Z:\\Orders\\Cat",
      finalDonePath: null,
      rawRelativePath: "photo.jpg",
      rawFileName: "photo.jpg",
      hasFinalQc: false,
      finalQcFileName: null,
      fileInstances: [],
      fileEvents: [],
      status: "in_progress",
      designerName: "Md. Sakim Shah_1379",
    });
    expect(resolved.fullPath).toBe("Z:\\Orders\\Cat\\Md. Sakim Shah_1379\\photo.jpg");
    expect(resolved.relativePath).toBe("Md. Sakim Shah_1379/photo.jpg");
  });

  it("prefers an existing designer path over a stale order-root candidate", () => {
    const resolved = resolveWorkflowItemReadablePath(
      {
        orderFolderPath: "Z:\\Orders\\Cat",
        finalDonePath: null,
        rawRelativePath: "photo.jpg",
        rawFileName: "photo.jpg",
        hasFinalQc: false,
        finalQcFileName: null,
        fileInstances: [],
        fileEvents: [],
        status: "in_progress",
        designerName: "Md. Sakim Shah_1379",
      },
      (candidate) => candidate.includes("Md. Sakim Shah_1379")
    );
    expect(resolved.fullPath).toBe("Z:\\Orders\\Cat\\Md. Sakim Shah_1379\\photo.jpg");
  });

  it("builds chronological timeline with events and snapshots", () => {
    const timeline = buildWorkflowItemTimeline(baseInput);
    expect(timeline.currentPath).toContain("Designer_1001");
    expect(timeline.timeline.some((e) => e.state === "In progress")).toBe(true);
    expect(timeline.timeline[0]?.state).toBe("Registered");
  });
});

describe("order-overview", () => {
  it("computes status counts with final_qc bucket", () => {
    const counts = computeStatusCounts([
      { id: "1", status: "in_progress", hasFinalQc: false, rawFileName: "a", designerName: null, qcName: null },
      { id: "2", status: "completed", hasFinalQc: true, rawFileName: "b", designerName: null, qcName: null },
    ]);
    expect(counts.in_progress).toBe(1);
    expect(counts.final_qc).toBe(1);
  });

  it("buckets reference files separately from production status", () => {
    const counts = computeStatusCounts([
      { id: "1", status: "not_started", hasFinalQc: false, isReference: true, rawFileName: "ref.tif", designerName: "Ada_1", qcName: null },
      { id: "2", status: "in_progress", hasFinalQc: false, rawFileName: "work.tif", designerName: null, qcName: null },
    ]);
    expect(counts.reference).toBe(1);
    expect(counts.in_progress).toBe(1);
    expect(counts.not_started).toBeUndefined();
  });

  it("summarizes file issues and unreclaimed reverts", () => {
    const issues = computeIssueSummary(
      [
        {
          id: "1",
          status: "need_qc",
          rawFileName: "a",
          designerName: null,
          qcName: null,
          fileFlags: [{ flagType: "qc_revert" }],
        },
      ],
      [{ reclaimedAt: null }, { reclaimedAt: new Date() }]
    );
    expect(issues.qcRevert).toBe(1);
    expect(issues.unreclaimedReverts).toBe(1);
    expect(issues.total).toBe(2);
  });
});

describe("performance report helpers", () => {
  const morningShift = { id: "morning", name: "Morning", startHour: 7, endHour: 15 };

  it("builds shift window for explicit work date", () => {
    const window = getShiftWindowForWorkDate(morningShift, "2026-07-06");
    expect(window.workDate).toBe("2026-07-06");
    expect(window.windowStart.getHours()).toBe(7);
    expect(window.windowEnd.getHours()).toBe(15);
  });

  it("detects workflow item overlap with shift window", () => {
    const window = getShiftWindowForWorkDate(morningShift, "2026-07-06");
    const now = new Date("2026-07-06T12:00:00");

    expect(
      itemTouchesWindow(
        {
          inProgressAt: new Date("2026-07-06T08:00:00"),
          needQcAt: new Date("2026-07-06T09:00:00"),
          qcInProgressAt: null,
          completedAt: null,
          finalQcAt: null,
        },
        window,
        now
      )
    ).toBe(true);

    expect(
      itemTouchesWindow(
        {
          inProgressAt: new Date("2026-07-05T08:00:00"),
          needQcAt: new Date("2026-07-05T09:00:00"),
          qcInProgressAt: null,
          completedAt: null,
          finalQcAt: null,
        },
        window,
        now
      )
    ).toBe(false);
  });

  it("aggregates hourly throughput buckets", () => {
    const window = getShiftWindowForWorkDate(morningShift, "2026-07-06");
    const series = buildHourlySeries(
      [
        {
          inProgressAt: new Date("2026-07-06T08:15:00"),
          needQcAt: new Date("2026-07-06T09:30:00"),
          completedAt: new Date("2026-07-06T10:05:00"),
        },
      ],
      window
    );

    const eight = series.find((bucket) => bucket.label === "08:00");
    const nine = series.find((bucket) => bucket.label === "09:00");
    const ten = series.find((bucket) => bucket.label === "10:00");

    expect(eight?.editsStarted).toBe(1);
    expect(nine?.submittedToQc).toBe(1);
    expect(ten?.qcCompleted).toBe(1);
  });
});

describe("admin-filters", () => {
  const shifts = [
    { id: "morning", name: "Morning", startHour: 8, endHour: 16 },
    { id: "evening", name: "Evening", startHour: 16, endHour: 0 },
    { id: "night", name: "Night", startHour: 0, endHour: 8 },
  ];

  it("validates work dates", async () => {
    const { isValidWorkDate } = await import("@/lib/admin-filters");
    expect(isValidWorkDate("2026-07-06")).toBe(true);
    expect(isValidWorkDate("2026-13-01")).toBe(false);
    expect(isValidWorkDate("bad")).toBe(false);
  });

  it("parses shift and work date into a window", async () => {
    const { parseAdminFilters } = await import("@/lib/admin-filters");
    const parsed = parseAdminFilters(
      { workDate: "2026-07-06", shiftId: "morning" },
      { shifts, now: new Date("2026-07-06T10:00:00") }
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.filters.shiftId).toBe("morning");
    expect(parsed.shiftWindow?.workDate).toBe("2026-07-06");
    expect(parsed.shiftWindow?.windowStart.getHours()).toBe(8);
  });

  it("treats All / empty shiftId as a full multi-shift window", async () => {
    const { parseAdminFilters } = await import("@/lib/admin-filters");
    const parsed = parseAdminFilters(
      { workDate: "2026-07-06", shiftId: "all" },
      { shifts, now: new Date("2026-07-06T10:00:00"), currentShiftId: "morning" }
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.filters.shiftId).toBe("all");
    expect(parsed.shiftWindow?.shift.id).toBe("all");
    expect(parsed.shiftWindow?.windowEnd.getTime()).toBeGreaterThan(
      parsed.shiftWindow!.windowStart.getTime()
    );

    const empty = parseAdminFilters(
      { workDate: "2026-07-06", shiftId: "" },
      { shifts, now: new Date("2026-07-06T10:00:00"), currentShiftId: "morning" }
    );
    expect(empty.filters.shiftId).toBe("all");
  });

  it("rejects invalid work dates", async () => {
    const { parseAdminFilters } = await import("@/lib/admin-filters");
    const parsed = parseAdminFilters(
      { workDate: "not-a-date", shiftId: "morning" },
      { shifts, now: new Date("2026-07-06T10:00:00") }
    );
    expect(parsed.error).toBe("Invalid workDate");
    expect(parsed.shiftWindow).toBeNull();
  });
});

describe("getEmployeeStats shift window", () => {
  it("maps performance report rows when shift options are provided", async () => {
    const { buildPerformanceReport } = await import("@/lib/performance-report");
    const { getEmployeeStats } = await import("@/lib/analytics");

    const report = await buildPerformanceReport({
      shiftId: "morning",
      workDate: "2026-07-06",
      now: new Date("2026-07-06T10:00:00"),
    });

    const employees = await getEmployeeStats(undefined, {
      shiftId: "morning",
      workDate: "2026-07-06",
      now: new Date("2026-07-06T10:00:00"),
    });

    if (!report) {
      expect(employees).toEqual([]);
      return;
    }

    expect(employees.length).toBe(report.employees.length);
    if (employees[0]) {
      expect(employees[0]).toHaveProperty("paceStatus");
      expect(employees[0]).toHaveProperty("activityCount");
    }
  });
});

describe("admin-analytics helpers", () => {
  it("aggregates status distribution labels", async () => {
    const {
      aggregateStatusDistribution,
      buildTopEmployeesBySubmissions,
      buildTopClientsByVolume,
    } = await import("@/lib/admin-analytics");

    const slices = aggregateStatusDistribution({
      in_progress: 3,
      need_qc: 2,
      completed: 0,
    });
    expect(slices).toHaveLength(2);
    expect(slices[0]?.status).toBe("in_progress");

    const employees = buildTopEmployeesBySubmissions(
      [
        {
          employeeId: "1",
          name: "Alice",
          designation: "Designer",
          rosterShift: null,
          roles: ["designer"],
          filesStarted: 2,
          filesSubmitted: 5,
          filesQcCompleted: 0,
          filesActive: 1,
          avgEditMinutes: null,
          avgQcMinutes: null,
          avgProductionGapMinutes: null,
          slowFiles: 0,
          reverts: 0,
          corrections: 0,
          wrongFolder: 0,
          overtimeSeconds: 0,
          paceStatus: "active",
          files: [],
        },
        {
          employeeId: "2",
          name: "Bob",
          designation: "Designer",
          rosterShift: null,
          roles: ["designer"],
          filesStarted: 1,
          filesSubmitted: 8,
          filesQcCompleted: 0,
          filesActive: 0,
          avgEditMinutes: null,
          avgQcMinutes: null,
          avgProductionGapMinutes: null,
          slowFiles: 0,
          reverts: 0,
          corrections: 0,
          wrongFolder: 0,
          overtimeSeconds: 0,
          paceStatus: "active",
          files: [],
        },
      ],
      1
    );
    expect(employees).toHaveLength(1);
    expect(employees[0]?.name).toBe("Bob");

    const clients = buildTopClientsByVolume(
      [
        { clientName: "Acme" },
        { clientName: "Acme" },
        { clientName: "Beta" },
      ],
      2
    );
    expect(clients[0]?.name).toBe("Acme");
    expect(clients[0]?.value).toBe(2);
  });

  it("builds top-20 client volume, target vs output, and manpower pace summaries", async () => {
    const {
      buildClientVolumeSummary,
      buildTargetVsOutputSummary,
      buildManpowerPaceSummary,
    } = await import("@/lib/admin-analytics");

    const manyClients = Array.from({ length: 25 }, (_, index) => ({
      clientName: `Client ${index + 1}`,
    }));
    // Add volume to first clients
    manyClients.push(
      { clientName: "Client 1" },
      { clientName: "Client 1" },
      { clientName: "Client 2" }
    );
    const clientSummary = buildClientVolumeSummary(manyClients, 20);
    expect(clientSummary.byVolume).toHaveLength(20);
    expect(clientSummary.byVolume[0]?.name).toBe("Client 1");
    expect(clientSummary.byVolume[0]?.value).toBe(3);
    expect(clientSummary.top).toEqual(clientSummary.byVolume);
    expect(clientSummary.totalClientsInWindow).toBe(25);
    expect(clientSummary.totalFilesInWindow).toBe(28);

    const targetVsOutput = buildTargetVsOutputSummary(
      {
        eligibleFiles: 10,
        achievedFiles: 7,
        achievementRatePercent: 70,
        earnedStandardMinutes: 100,
        elapsedMinutes: 125,
        elapsedEfficiencyPercent: 80,
      },
      {
        activeFiles: 0,
        qcInProgress: 0,
        editsStarted: 12,
        submittedToQc: 10,
        qcCompleted: 8,
        finalQc: 0,
      }
    );
    expect(targetVsOutput.missedFiles).toBe(3);
    expect(targetVsOutput.elapsedEfficiencyPercent).toBe(80);
    expect(targetVsOutput.editsStarted).toBe(12);

    const manpower = buildManpowerPaceSummary(
      [
        {
          employeeId: "1",
          name: "A",
          designation: null,
          rosterShift: null,
          roles: ["designer"],
          filesStarted: 0,
          filesSubmitted: 1,
          filesQcCompleted: 0,
          filesActive: 0,
          avgEditMinutes: null,
          avgQcMinutes: null,
          avgProductionGapMinutes: null,
          slowFiles: 0,
          reverts: 0,
          corrections: 0,
          wrongFolder: 0,
          overtimeSeconds: 0,
          paceStatus: "slow",
          files: [],
        },
        {
          employeeId: "2",
          name: "B",
          designation: null,
          rosterShift: null,
          roles: ["designer"],
          filesStarted: 0,
          filesSubmitted: 1,
          filesQcCompleted: 0,
          filesActive: 0,
          avgEditMinutes: null,
          avgQcMinutes: null,
          avgProductionGapMinutes: null,
          slowFiles: 0,
          reverts: 0,
          corrections: 0,
          wrongFolder: 0,
          overtimeSeconds: 0,
          paceStatus: "pro_active",
          files: [],
        },
        {
          employeeId: "3",
          name: "C",
          designation: null,
          rosterShift: null,
          roles: ["qc"],
          filesStarted: 0,
          filesSubmitted: 0,
          filesQcCompleted: 0,
          filesActive: 0,
          avgEditMinutes: null,
          avgQcMinutes: null,
          avgProductionGapMinutes: null,
          slowFiles: 0,
          reverts: 0,
          corrections: 0,
          wrongFolder: 0,
          overtimeSeconds: 0,
          paceStatus: "idle",
          files: [],
        },
      ],
      5,
      2
    );
    expect(manpower.withoutTrackedActivity).toBe(3);
    expect(manpower.pace.slow).toBe(1);
    expect(manpower.pace.pro_active).toBe(1);
    expect(manpower.pace.idle).toBe(1);
    expect(manpower.pace.active).toBe(0);
  });

  it("ranks clients by edit-time achievement with min eligible sample", async () => {
    const { buildClientPerformanceSummary } = await import("@/lib/admin-analytics");
    const window = {
      windowStart: new Date("2026-07-15T08:00:00"),
      windowEnd: new Date("2026-07-15T16:00:00"),
    };
    const needQcAt = new Date("2026-07-15T10:00:00");

    const rows = buildClientPerformanceSummary(
      [
        // Strong performer: 3/3 met
        ...Array.from({ length: 3 }, () => ({
          needQcAt,
          editDurationSeconds: 8 * 60,
          targetEditMinutes: null,
          order: {
            clientName: "Best Co",
            avgEditMinutes: 10,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 2,
          },
        })),
        // Weaker: 1/3 met — should rank below Best Co
        {
          needQcAt,
          editDurationSeconds: 8 * 60,
          targetEditMinutes: null,
          order: {
            clientName: "Mixed Co",
            avgEditMinutes: 10,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 2,
          },
        },
        {
          needQcAt,
          editDurationSeconds: 15 * 60,
          targetEditMinutes: null,
          order: {
            clientName: "Mixed Co",
            avgEditMinutes: 10,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 2,
          },
        },
        {
          needQcAt,
          editDurationSeconds: 15 * 60,
          targetEditMinutes: null,
          order: {
            clientName: "Mixed Co",
            avgEditMinutes: 10,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 2,
          },
        },
        // Below min sample — excluded
        {
          needQcAt,
          editDurationSeconds: 5 * 60,
          targetEditMinutes: null,
          order: {
            clientName: "Tiny Co",
            avgEditMinutes: 10,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 2,
          },
        },
        {
          needQcAt,
          editDurationSeconds: 5 * 60,
          targetEditMinutes: null,
          order: {
            clientName: "Tiny Co",
            avgEditMinutes: 10,
            productionMinutesPerImage: 10,
            qcMinutesPerImage: 2,
          },
        },
      ],
      window,
      20
    );

    expect(rows.map((row) => row.name)).toEqual(["Best Co", "Mixed Co"]);
    expect(rows[0]?.value).toBe(100);
    expect(rows[1]?.value).toBeCloseTo(33.33, 1);
    expect(rows[0]?.subtitle).toContain("3 files");
  });
});

describe("issues-analytics helpers", () => {
  it("builds hourly issue buckets and filters by type", async () => {
    const { buildIssuesHourlySeries, filterIssuesByType } = await import("@/lib/issues-analytics");

    const window = {
      windowStart: new Date("2026-07-06T08:00:00"),
      windowEnd: new Date("2026-07-06T11:00:00"),
    };

    const series = buildIssuesHourlySeries(
      [
        { occurredAt: new Date("2026-07-06T08:30:00"), kind: "revert" },
        { occurredAt: new Date("2026-07-06T09:15:00"), kind: "correction" },
        { occurredAt: new Date("2026-07-06T09:45:00"), kind: "flag" },
      ],
      window
    );

    expect(series).toHaveLength(3);
    expect(series[0]?.reverts).toBe(1);
    expect(series[1]?.corrections).toBe(1);
    expect(series[1]?.flags).toBe(1);

    const items = [
      {
        id: "1",
        kind: "revert" as const,
        type: "designer_revert",
        severity: "warning" as const,
        title: "t",
        details: "d",
        fileName: "f",
        orderId: "o",
        orderFolderName: "of",
        mainOrderId: null,
        employeeName: null,
        occurredAt: new Date().toISOString(),
        reviewed: false,
        ageHours: 1,
      },
      {
        id: "2",
        kind: "flag" as const,
        type: "qc_revert",
        severity: "warning" as const,
        title: "t",
        details: "d",
        fileName: "f",
        orderId: "o",
        orderFolderName: "of",
        mainOrderId: null,
        employeeName: null,
        occurredAt: new Date().toISOString(),
        reviewed: true,
        ageHours: 1,
      },
    ];

    expect(filterIssuesByType(items, "revert")).toHaveLength(1);
    expect(filterIssuesByType(items, "all")).toHaveLength(2);
  });
});

describe("designer root file paths", () => {
  it("detects files directly in designer folders", () => {
    const order = "C:/orders/Test";
    expect(isDesignerRootFilePath(order, "C:/orders/Test/Abul Kalam_1474/photo.psd")).toBe(true);
    expect(isDesignerRootFilePath(order, "C:/orders/Test/Abul Kalam_1474/_Claimed/photo.psd")).toBe(
      false
    );
    expect(isDesignerRootFilePath(order, "C:/orders/Test/Abul Kalam_1474/sub/photo.psd")).toBe(false);
  });
});

describe("csv-export", () => {
  it("escapes commas and quotes in CSV cells", () => {
    expect(escapeCsvCell('say "hello"')).toBe('"say ""hello"""');
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
  });

  it("builds CSV with header row", () => {
    const csv = rowsToCsv(
      ["Name", "Count"],
      [
        ["Alice", 3],
        ["Bob", 1],
      ]
    );
    expect(csv).toContain("Name,Count");
    expect(csv).toContain("Alice,3");
    expect(csv).toContain("Bob,1");
  });
});

describe("admin-overtime CSV", () => {
  it("exports only approved sessions", () => {
    const csv = approvedOvertimeToCsv([
      {
        id: "1",
        employeeId: "1001",
        employeeName: "Alice",
        workDate: "2026-07-06",
        scheduledShiftId: "A",
        scheduledStartAt: "2026-07-06T07:00:00.000Z",
        scheduledEndAt: "2026-07-06T15:00:00.000Z",
        overtimeStartedAt: "2026-07-06T15:00:00.000Z",
        overtimeEndedAt: "2026-07-06T16:00:00.000Z",
        status: "approved",
        startMode: "auto",
        totalProductionSeconds: 1800,
        totalQcSeconds: 600,
        totalOvertimeSeconds: 2400,
        approvedById: "admin",
        approvedAt: "2026-07-06T16:05:00.000Z",
        notes: null,
        activities: [],
      },
      {
        id: "2",
        employeeId: "1002",
        employeeName: "Bob",
        workDate: "2026-07-06",
        scheduledShiftId: "A",
        scheduledStartAt: "2026-07-06T07:00:00.000Z",
        scheduledEndAt: "2026-07-06T15:00:00.000Z",
        overtimeStartedAt: "2026-07-06T15:00:00.000Z",
        overtimeEndedAt: null,
        status: "active",
        startMode: "auto",
        totalProductionSeconds: 0,
        totalQcSeconds: 0,
        totalOvertimeSeconds: 0,
        approvedById: null,
        approvedAt: null,
        notes: null,
        activities: [],
      },
    ]);
    expect(csv).toContain("Alice");
    expect(csv).not.toContain("Bob");
    expect(csv).toContain("40");
  });
});

describe("workflow-item-preview", () => {
  it("allows paths under order and final-done roots", () => {
    expect(
      isPathAllowedForWorkflowPreview(
        "D:\\Orders\\CategoryA\\Designer_1001\\photo.jpg",
        "D:\\Orders\\CategoryA",
        "D:\\Final Done\\Client"
      )
    ).toBe(true);
    expect(
      isPathAllowedForWorkflowPreview(
        "D:\\Final Done\\Client\\photo.jpg",
        "D:\\Orders\\CategoryA",
        "D:\\Final Done\\Client"
      )
    ).toBe(true);
  });

  it("rejects paths outside registered roots", () => {
    expect(
      isPathAllowedForWorkflowPreview(
        "C:\\Windows\\photo.jpg",
        "D:\\Orders\\CategoryA",
        null
      )
    ).toBe(false);
  });

  it("maps preview content types and browser support", () => {
    expect(imagePreviewContentType("photo.jpg")).toBe("image/jpeg");
    expect(imagePreviewContentType("photo.psd")).toBe("image/jpeg");
    expect(imagePreviewContentType("photo.tif")).toBe("image/jpeg");
    expect(isBrowserPreviewableImage("photo.jpg")).toBe(true);
    expect(isBrowserPreviewableImage("photo.psd")).toBe(true);
    expect(isBrowserPreviewableImage("photo.tiff")).toBe(true);
  });
});
