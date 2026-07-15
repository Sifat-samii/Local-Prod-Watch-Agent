import type { SessionUser } from "@/lib/session-types";
import { resolveAnalyticsRequestContext, type AnalyticsRequestContext } from "@/lib/analytics/request-context";
import type { ParsedAdminFilters } from "@/lib/admin-filters";
import type { z } from "zod";
import { AssistantFiltersSchema } from "../schema";

export type AssistantFilterInput = z.infer<typeof AssistantFiltersSchema>;

export type AssistantFilterContext = {
  context: AnalyticsRequestContext;
  parsed: ParsedAdminFilters;
};

/**
 * Resolve assistant filters the same way admin APIs do
 * (`resolveAnalyticsRequestContext` → ParsedAdminFilters). Ensures tool numbers
 * match the corresponding admin page for the same workDate/shiftId.
 */
export async function resolveAssistantFilters(
  user: SessionUser,
  filters?: AssistantFilterInput,
  now = new Date()
): Promise<{ ok: true; value: AssistantFilterContext } | { ok: false; error: string }> {
  const params = new URLSearchParams();
  if (filters?.workDate) params.set("workDate", filters.workDate);
  if (filters?.shiftId) params.set("shiftId", filters.shiftId);
  if (filters?.fromDate) params.set("fromDate", filters.fromDate);
  if (filters?.toDate) params.set("toDate", filters.toDate);

  const resolved = await resolveAnalyticsRequestContext({
    searchParams: params,
    user,
    now,
  });

  if ("error" in resolved) {
    return { ok: false, error: resolved.error ?? "Unable to resolve admin filters" };
  }

  const { context } = resolved;
  const parsed: ParsedAdminFilters = {
    filters: {
      workDate: context.filters.workDate,
      shiftId: context.filters.shiftId,
      fromDate: filters?.fromDate ?? context.filters.workDate,
      toDate: filters?.toDate ?? context.filters.workDate,
    },
    shiftWindow: context.window,
    shifts: context.shifts,
    currentShiftId: context.currentShift?.id ?? null,
  };

  return { ok: true, value: { context, parsed } };
}
