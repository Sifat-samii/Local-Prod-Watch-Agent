import path from "path";
import { describe, expect, it } from "vitest";
import { shouldIncludeInClientDeliveryTree } from "@/lib/folder-utils";
import {
  filterClientDeliveryTree,
  normalizeRelativeFolderPath,
  resolveCategoryFinalDonePath,
  resolveCategoryRelativePath,
  type DeliveryTreeNode,
} from "@/lib/qc2-paths";

describe("qc2-paths", () => {  const mainRoot = path.resolve("D:/Clients/MainOrder");
  const categoryRoot = path.resolve("D:/Clients/MainOrder/ClientA/Season2026/Category1");

  it("resolves nested category path relative to main order", () => {
    expect(resolveCategoryRelativePath(mainRoot, categoryRoot)).toBe(
      "ClientA/Season2026/Category1"
    );
  });

  it("normalizes relative folder paths", () => {
    expect(normalizeRelativeFolderPath(".\\ClientA\\Season\\")).toBe("ClientA/Season");
  });

  it("builds nested Final Done category path under main order name", () => {
    expect(
      resolveCategoryFinalDonePath("D:/Final Done", "MainOrder", "ClientA/Season2026/Category1")
    ).toBe(path.resolve("D:/Final Done/MainOrder/ClientA/Season2026/Category1"));
  });

  it("builds flat Final Done path when category sits directly under main", () => {
    expect(resolveCategoryFinalDonePath("D:/Final Done", "MainOrder", "Category1")).toBe(
      path.resolve("D:/Final Done/MainOrder/Category1")
    );
  });

  it("rejects category paths outside the main order folder", () => {
    expect(() =>
      resolveCategoryRelativePath(mainRoot, path.resolve("D:/Clients/Other/Category1"))
    ).toThrow(/inside the main order folder/i);
  });

  it("filters production folders out of the client delivery tree", () => {
    const tree: DeliveryTreeNode[] = [
      {
        name: "ClientA",
        relativePath: "ClientA",
        children: [
          {
            name: "Category1",
            relativePath: "ClientA/Category1",
            children: [
              {
                name: "Batch A",
                relativePath: "ClientA/Category1/Batch A",
                children: [],
              },
              {
                name: "Abul Kalam_1474",
                relativePath: "ClientA/Category1/Abul Kalam_1474",
                children: [],
              },
              {
                name: "_Need_QC",
                relativePath: "ClientA/Category1/_Need_QC",
                children: [],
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
    expect(filtered[0]?.children[0]?.children.map((node) => node.name)).toEqual(["Batch A"]);
  });
});
