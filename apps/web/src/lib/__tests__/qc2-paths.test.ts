import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { shouldIncludeInClientDeliveryTree } from "@/lib/folder-utils";
import {
  ensureFinalDoneRootBesideMainOrder,
  FINAL_DONE_FOLDER_NAME,
  resolveFinalDoneRootBesideMainOrder,
} from "@/lib/designer-folders";
import {
  FINAL_DONE_TIFF_FOLDER,
  ensureFinalDoneCategoryFolder,
  ensureFinalDoneMainOrderTree,
  filterClientDeliveryTree,
  normalizeRelativeFolderPath,
  resolveCategoryFinalDonePath,
  resolveCategoryRelativePath,
  resolveMainOrderMirrorRelativePath,
  resolveTiffRoot,
  type DeliveryTreeNode,
} from "@/lib/qc2-paths";

describe("qc2-paths", () => {
  const cleanupDirs: string[] = [];
  afterEach(async () => {
    for (const dir of cleanupDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });
  const finalDoneRoot = "D:/_Final Done";
  const mainRoot = path.resolve("D:/2026/ClientA/Main order folder");
  const category1 = path.resolve(mainRoot, "Category1");
  const category2 = path.resolve(mainRoot, "folder", "Category2");

  it("places only the main order folder name beneath Final Done", () => {
    expect(resolveMainOrderMirrorRelativePath(finalDoneRoot, mainRoot)).toBe(
      "Main order folder"
    );
  });

  it("resolves nested category path relative to main order", () => {
    expect(resolveCategoryRelativePath(mainRoot, category1)).toBe("Category1");
    expect(resolveCategoryRelativePath(mainRoot, category2)).toBe("folder/Category2");
  });

  it("normalizes relative folder paths", () => {
    expect(normalizeRelativeFolderPath(".\\ClientA\\Season\\")).toBe("ClientA/Season");
  });

  it("builds Tiff root directly under the main order folder", () => {
    expect(resolveTiffRoot(finalDoneRoot, mainRoot)).toBe(
      path.resolve("D:/_Final Done/Main order folder/Tiff")
    );
  });

  it("builds nested Final Done category path under Tiff", () => {
    expect(
      resolveCategoryFinalDonePath(finalDoneRoot, mainRoot, "Category1")
    ).toBe(
      path.resolve("D:/_Final Done/Main order folder/Tiff/Category1")
    );
    expect(
      resolveCategoryFinalDonePath(finalDoneRoot, mainRoot, "folder/Category2")
    ).toBe(
      path.resolve(
        "D:/_Final Done/Main order folder/Tiff/folder/Category2"
      )
    );
  });

  it("uses Tiff folder name constant", () => {
    expect(FINAL_DONE_TIFF_FOLDER).toBe("Tiff");
  });

  it("rejects category paths outside the main order folder", () => {
    expect(() =>
      resolveCategoryRelativePath(mainRoot, path.resolve("D:/Clients/Other/Category1"))
    ).toThrow(/inside the main order folder/i);
  });

  it("filters production folders out of the client delivery tree", () => {
    const tree: DeliveryTreeNode[] = [
      {
        name: "Category1",
        relativePath: "Category1",
        children: [
          {
            name: "Batch A",
            relativePath: "Category1/Batch A",
            children: [],
          },
          {
            name: "Abul Kalam_1474",
            relativePath: "Category1/Abul Kalam_1474",
            children: [],
          },
          {
            name: "_Need_QC",
            relativePath: "Category1/_Need_QC",
            children: [],
          },
        ],
      },
      {
        name: "folder",
        relativePath: "folder",
        children: [
          {
            name: "Category2",
            relativePath: "folder/Category2",
            children: [
              {
                name: "Batch A",
                relativePath: "folder/Category2/Batch A",
                children: [
                  {
                    name: "SubFolder",
                    relativePath: "folder/Category2/Batch A/SubFolder",
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    ];

    expect(shouldIncludeInClientDeliveryTree("Abul Kalam_1474")).toBe(false);
    expect(shouldIncludeInClientDeliveryTree("_Need_QC")).toBe(false);
    expect(shouldIncludeInClientDeliveryTree("Batch A")).toBe(true);

    const filtered = filterClientDeliveryTree(tree);
    expect(filtered.map((node) => node.name)).toEqual(["Category1", "folder"]);
    expect(filtered[0]?.children.map((node) => node.name)).toEqual(["Batch A"]);
    expect(filtered[1]?.children[0]?.children[0]?.children[0]?.name).toBe("SubFolder");
  });

  it("creates the full client tree under Tiff on disk", async () => {
    const finalRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pt-qc2-paths-final-"));
    cleanupDirs.push(finalRoot);

    const mainFolderPath = path.join(finalRoot, "2026", "ClientA", "Main order folder");
    const tree: DeliveryTreeNode[] = [
      {
        name: "Category1",
        relativePath: "Category1",
        children: [
          {
            name: "Batch A",
            relativePath: "Category1/Batch A",
            children: [
              {
                name: "SubFolder",
                relativePath: "Category1/Batch A/SubFolder",
                children: [],
              },
            ],
          },
        ],
      },
      {
        name: "folder",
        relativePath: "folder",
        children: [
          {
            name: "Category2",
            relativePath: "folder/Category2",
            children: [
              {
                name: "Batch A",
                relativePath: "folder/Category2/Batch A",
                children: [],
              },
            ],
          },
        ],
      },
    ];

    const created = await ensureFinalDoneMainOrderTree(finalRoot, mainFolderPath, tree);
    expect(created).toContain("Category1/Batch A/SubFolder");
    expect(created).toContain("folder/Category2/Batch A");

    const tiffRoot = resolveTiffRoot(finalRoot, mainFolderPath);
    await expect(
      fs.access(path.join(tiffRoot!, "Category1", "Batch A", "SubFolder"))
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(tiffRoot!, "folder", "Category2", "Batch A"))
    ).resolves.toBeUndefined();

    const category1Path = await ensureFinalDoneCategoryFolder(
      finalRoot,
      mainFolderPath,
      "Category1"
    );
    expect(category1Path).toBe(path.join(tiffRoot!, "Category1"));
  });
});

describe("final done root beside main order", () => {
  const cleanupDirs: string[] = [];
  afterEach(async () => {
    for (const dir of cleanupDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it("resolves _Final Done as a sibling of the main order folder", () => {
    const mainFolderPath = path.resolve("D:/2026/ClientA/Main order folder");
    expect(resolveFinalDoneRootBesideMainOrder(mainFolderPath)).toBe(
      path.resolve("D:/2026/ClientA/_Final Done")
    );
    expect(FINAL_DONE_FOLDER_NAME).toBe("_Final Done");
  });

  it("creates _Final Done when missing and reuses it when present", async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "pt-final-done-root-"));
    cleanupDirs.push(base);
    const mainFolderPath = path.join(base, "FN_Summer_2026");
    await fs.mkdir(mainFolderPath, { recursive: true });

    const created = await ensureFinalDoneRootBesideMainOrder(mainFolderPath);
    expect(created).toBe(path.join(base, "_Final Done"));
    await expect(fs.access(created)).resolves.toBeUndefined();

    const reused = await ensureFinalDoneRootBesideMainOrder(mainFolderPath);
    expect(reused).toBe(created);
  });
});
