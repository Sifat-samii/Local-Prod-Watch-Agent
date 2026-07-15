import { getQc2OrdersSummary } from "@/lib/qc2-summary";
import { fact, makeToolResult, type AssistantToolResult } from "./envelope";

/** Live QC2 panel summary — not shift-windowed (same as GET /api/qc2/orders). */
export async function getQc2SummaryTool(): Promise<AssistantToolResult> {
  try {
    const mains = await getQc2OrdersSummary();
    const pendingArrange = mains.reduce(
      (sum, main) =>
        sum + main.categories.reduce((s, cat) => s + cat.pendingArrangeCount, 0),
      0
    );
    const canArrangeCategories = mains.reduce(
      (sum, main) => sum + main.categories.filter((c) => c.canArrange).length,
      0
    );
    const readyToUpload = mains.filter((m) => m.readyToUpload).length;
    const allFinalQcComplete = mains.filter((m) => m.allFinalQcComplete).length;

    return makeToolResult({
      tool: "get_qc2_summary",
      status: "ok",
      filters: {},
      metricIds: ["ready_to_upload"],
      limitations: [
        "Live QC2 portfolio snapshot — not filtered by workDate/shift.",
        "Main-order list capped at 25 for the assistant.",
      ],
      facts: [
        fact("mainOrders", "Main orders in QC2 view", mains.length, "getQc2OrdersSummary", "orders"),
        fact("pendingArrangeFiles", "Pending arrange files", pendingArrange, "qc2.pendingArrangeCount", "files"),
        fact("categoriesCanArrange", "Categories ready to arrange", canArrangeCategories, "qc2.canArrange", "categories"),
        fact("readyToUpload", "Ready to upload", readyToUpload, "ready_to_upload", "main orders"),
        fact("allFinalQcComplete", "All Final QC complete", allFinalQcComplete, "qc2.allFinalQcComplete", "main orders"),
      ],
      data: {
        mains: mains.slice(0, 25).map((main) => ({
          id: main.id,
          mainFolderName: main.mainFolderName,
          clientName: main.clientName,
          status: main.status,
          qcProgress: main.qcProgress,
          allFinalQcComplete: main.allFinalQcComplete,
          allFinalQcCompleted: main.allFinalQcCompleted,
          readyToUpload: main.readyToUpload,
          categoryCount: main.categories.length,
          pendingArrangeCount: main.categories.reduce((s, c) => s + c.pendingArrangeCount, 0),
        })),
      },
    });
  } catch (error) {
    return makeToolResult({
      tool: "get_qc2_summary",
      status: "error",
      filters: {},
      metricIds: [],
      limitations: [],
      facts: [],
      data: null,
      error: error instanceof Error ? error.message : "QC2 summary tool failed",
    });
  }
}
