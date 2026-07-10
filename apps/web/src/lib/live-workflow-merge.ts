import { computeMainOrderDisplayStatus } from "./order-progress";

type CategoryDisplay = {
  primary: string;
  badges: string[];
  qcProgress: number;
  qcComplete: boolean;
  finalQcComplete: boolean;
  finalQcCompleted: boolean;
  hasFinalQc: boolean;
  productionClosed?: boolean;
};

export type LiveWorkflowCategory = {
  id: string;
  folderName: string;
  folderPath: string;
  clientName: string | null;
  imageCategory: string | null;
  orderCategoryName?: string | null;
  isPriority?: boolean;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  workflowItems: unknown[];
  fileRevertLogs: unknown[];
  display?: CategoryDisplay;
};

export type LiveWorkflowMainOrder = {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  status: string;
  categories: LiveWorkflowCategory[];
  display: {
    primary: string;
    badges: string[];
    qcProgress: number;
    allQcComplete: boolean;
    allFinalQcComplete: boolean;
    allFinalQcCompleted: boolean;
    hasAnyFinalQc: boolean;
    readyToUpload: boolean;
  };
  registrationShift?: { id: string | null; name: string | null } | null;
};

export type WorkflowCategoryRefreshPayload = {
  orderId: string;
  mainOrderId: string | null;
  orphanMainOrderId: string | null;
  refresh: "category";
  category: LiveWorkflowCategory;
  mainOrder?: LiveWorkflowMainOrder;
  reconciled?: number;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object";
}

export function isWorkflowCategoryRefreshPayload(
  payload: unknown
): payload is WorkflowCategoryRefreshPayload {
  if (!isObject(payload)) return false;
  if (payload.refresh !== "category") return false;
  if (typeof payload.orderId !== "string" || !payload.orderId.trim()) return false;
  if (payload.mainOrderId !== null && typeof payload.mainOrderId !== "string") return false;
  if (
    payload.orphanMainOrderId !== null &&
    typeof payload.orphanMainOrderId !== "string"
  ) {
    return false;
  }
  if (!isObject(payload.category)) return false;
  if (typeof payload.category.id !== "string" || !payload.category.id.trim()) return false;
  if (payload.mainOrder !== undefined && !isObject(payload.mainOrder)) return false;
  if (payload.reconciled !== undefined && typeof payload.reconciled !== "number") return false;
  return true;
}

function recomputeMainOrderDisplay(main: LiveWorkflowMainOrder): LiveWorkflowMainOrder["display"] {
  return computeMainOrderDisplayStatus(
    main.status,
    main.categories.map((category) => ({
      ...(category.display ?? {
        primary: category.status,
        badges: [],
        qcProgress: 0,
        qcComplete: false,
        finalQcComplete: false,
        finalQcCompleted: false,
        hasFinalQc: false,
      }),
      totalImageCount: category.totalImageCount,
    }))
  );
}

export function mergeLiveMainOrder(
  mainOrders: LiveWorkflowMainOrder[],
  updated: LiveWorkflowMainOrder
): LiveWorkflowMainOrder[] {
  const index = mainOrders.findIndex((main) => main.id === updated.id);
  if (index === -1) {
    return [updated, ...mainOrders];
  }
  const next = [...mainOrders];
  next[index] = updated;
  return next;
}

export function mergeLiveCategoryOrder(
  mainOrders: LiveWorkflowMainOrder[],
  input: {
    mainOrderId: string | null;
    orphanMainOrderId: string | null;
    category: LiveWorkflowCategory;
  }
): LiveWorkflowMainOrder[] {
  const targetId = input.mainOrderId ?? input.orphanMainOrderId;
  if (!targetId) return mainOrders;

  const index = mainOrders.findIndex((main) => main.id === targetId);
  if (index === -1) {
    return mainOrders;
  }

  const main = mainOrders[index]!;
  const categories = main.categories.some((category) => category.id === input.category.id)
    ? main.categories.map((category) =>
        category.id === input.category.id ? input.category : category
      )
    : [...main.categories, input.category];

  const updated: LiveWorkflowMainOrder = {
    ...main,
    categories,
    display: recomputeMainOrderDisplay({ ...main, categories }),
  };

  const next = [...mainOrders];
  next[index] = updated;
  return next;
}

export function removeLiveCategoryOrder(
  mainOrders: LiveWorkflowMainOrder[],
  orderId: string
): LiveWorkflowMainOrder[] {
  return mainOrders
    .map((main) => {
      const categories = main.categories.filter((category) => category.id !== orderId);
      if (categories.length === main.categories.length) return main;
      if (categories.length === 0) return null;
      return {
        ...main,
        categories,
        display: recomputeMainOrderDisplay({ ...main, categories }),
      };
    })
    .filter((main): main is LiveWorkflowMainOrder => main != null);
}

export function extractRealtimeOrderId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const orderId = (payload as { orderId?: unknown }).orderId;
  return typeof orderId === "string" && orderId.trim() ? orderId : null;
}

export function extractRealtimeMainOrderId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const mainOrderId = (payload as { mainOrderId?: unknown }).mainOrderId;
  return typeof mainOrderId === "string" && mainOrderId.trim() ? mainOrderId : null;
}
