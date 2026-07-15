import { buildClientAnalytics } from "@/lib/client-analytics";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";

export async function getClientCategoryAnalyticsTool(
  clientId: string
): Promise<AssistantToolResult> {
  const id = clientId.trim();
  if (!id) {
    return makeToolResult({
      tool: "get_client_category_analytics",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: "clientId is required.",
    });
  }

  try {
    const analytics = await buildClientAnalytics(id);
    if (!analytics) {
      return makeToolResult({
        tool: "get_client_category_analytics",
        status: "empty",
        filters: {},
        metricIds: [],
        limitations: [],
        facts: [],
        data: null,
        error: `No client analytics for "${id}".`,
      });
    }

    const totals = analytics.totals as Record<string, unknown>;
    const totalFacts = Object.entries(totals)
      .filter(([, v]) => typeof v === "number" || typeof v === "string" || v == null)
      .slice(0, 20)
      .map(([key, value]) =>
        fact(
          `totals.${key}`,
          key,
          value as string | number | null,
          `clientAnalytics.totals.${key}`
        )
      );

    return makeToolResult({
      tool: "get_client_category_analytics",
      status: "ok",
      generatedAt: analytics.generatedAt,
      filters: {},
      metricIds: [],
      limitations: [
        "Client analytics is not shift-windowed — matches Admin Client analytics.",
        "Recent orders capped at 15 for the assistant.",
      ],
      facts: [
        fact("clientId", "Client ID", analytics.client.id, "client.id"),
        fact("clientName", "Client name", analytics.client.name, "client.name"),
        ...totalFacts,
        fact("categories", "Categories", analytics.categories.length, "client.categories", "categories"),
      ],
      data: {
        client: analytics.client,
        totals: analytics.totals,
        categories: analytics.categories.slice(0, 30),
        recentOrders: analytics.recentOrders.slice(0, 15),
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_client_category_analytics",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "Client analytics tool failed",
    });
  }
}
