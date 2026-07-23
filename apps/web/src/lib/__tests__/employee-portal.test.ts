import { describe, expect, it } from "vitest";
import { workflowItemBelongsToEmployee } from "@/lib/employee-portal";

describe("employee-portal ownership", () => {
  it("matches designer and QC labels by employee id", () => {
    expect(
      workflowItemBelongsToEmployee(
        { designerName: "Abul Kalam_1474", qcName: null },
        "1474"
      )
    ).toBe(true);
    expect(
      workflowItemBelongsToEmployee(
        { designerName: null, qcName: "Md. Saydul Islam_1060_QC" },
        "1060"
      )
    ).toBe(true);
    expect(
      workflowItemBelongsToEmployee(
        { designerName: "Abul Kalam_1474", qcName: null },
        "1060"
      )
    ).toBe(false);
  });
});
