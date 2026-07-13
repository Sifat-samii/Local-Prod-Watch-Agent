import { describe, expect, it } from "vitest";
import { decodeOperationsCursor, encodeOperationsCursor } from "../operations/cursor";
import { parseIssueOperationsFilters, parseOrderOperationsFilters, parseWorkflowOperationsFilters, setOperationsUrlFilter } from "../operations/query";

describe("admin operations contracts", () => {
  it("bounds list page sizes and rejects unsupported sort values", () => {
    const workflow = parseWorkflowOperationsFilters(new URLSearchParams("pageSize=999&sort=unsafe&priority=true"));
    expect(workflow.pageSize).toBe(100);
    expect(workflow.sort).toBe("activity_desc");
    expect(workflow.priority).toBe("true");
    expect(parseOrderOperationsFilters(new URLSearchParams("pageSize=-2")).pageSize).toBe(25);
  });

  it("uses the active issue queue and supplied shift context by default", () => {
    const filters = parseIssueOperationsFilters(new URLSearchParams(), { workDate: "2026-07-13", shiftId: "shift-a" });
    expect(filters).toMatchObject({ status: "open", workDate: "2026-07-13", shiftId: "shift-a", pageSize: 25 });
  });

  it("resets cursor when a URL filter changes", () => {
    const next = setOperationsUrlFilter(new URLSearchParams("cursor=old&status=open"), { status: "resolved" });
    expect(next.get("cursor")).toBeNull();
    expect(next.get("status")).toBe("resolved");
  });

  it("binds opaque cursors to their sort contract", () => {
    const encoded = encodeOperationsCursor({ sort: "activity_desc", key: "2026-07-13T00:00:00.000Z", id: "row-1" });
    expect(decodeOperationsCursor(encoded, "activity_desc")?.id).toBe("row-1");
    expect(decodeOperationsCursor(encoded, "client_asc")).toBeNull();
    expect(decodeOperationsCursor("invalid", "activity_desc")).toBeNull();
  });
});
