import { describe, expect, it } from "vitest";
import {
  parseOrderOperationsFilters,
  parseWorkflowOperationsFilters,
} from "@/lib/operations/query";
import { listOrderOperations } from "@/lib/operations/orders-repository";
import { listWorkflowOperations } from "@/lib/operations/workflow-repository";

describe("operations summary and reference-data separation", () => {
  it("keeps Workflow rows/page identical when refreshes omit retained options", async () => {
    const filters = parseWorkflowOperationsFilters(new URLSearchParams("pageSize=10"));
    const [full, refresh] = await Promise.all([
      listWorkflowOperations(filters),
      listWorkflowOperations(filters, { includeOptions: false }),
    ]);
    expect(refresh.rows).toEqual(full.rows);
    expect(refresh.page).toEqual(full.page);
    expect(refresh.filters).toEqual(full.filters);
    expect(full.options).toBeDefined();
    expect(refresh.options).toBeUndefined();
  });

  it("keeps Orders rows/page identical and preserves cursor stability", async () => {
    const filters = parseOrderOperationsFilters(new URLSearchParams("pageSize=3"));
    const [full, refresh] = await Promise.all([
      listOrderOperations(filters),
      listOrderOperations(filters, { includeOptions: false }),
    ]);
    expect(refresh.rows).toEqual(full.rows);
    expect(refresh.page).toEqual(full.page);
    expect(full.options).toBeDefined();
    expect(refresh.options).toBeUndefined();

    if (full.page.nextCursor) {
      const nextFilters = { ...filters, cursor: full.page.nextCursor };
      const next = await listOrderOperations(nextFilters, { includeOptions: false });
      const firstIds = new Set(full.rows.map((row) => row.id));
      expect(next.rows.every((row) => !firstIds.has(row.id))).toBe(true);
    }
  });

  it("preserves Workflow cursor stability across UTC timestamp boundaries", async () => {
    const filters = parseWorkflowOperationsFilters(new URLSearchParams("pageSize=3"));
    const first = await listWorkflowOperations(filters, { includeOptions: false });
    if (first.page.nextCursor) {
      const next = await listWorkflowOperations(
        { ...filters, cursor: first.page.nextCursor },
        { includeOptions: false }
      );
      const firstIds = new Set(first.rows.map((row) => row.id));
      expect(next.rows.every((row) => !firstIds.has(row.id))).toBe(true);
    }
  });
});
