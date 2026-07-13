export const OPERATIONS_DEFAULT_PAGE_SIZE = 25;
export const OPERATIONS_MAX_PAGE_SIZE = 100;

export type OperationsPageInfo = {
  nextCursor: string | null;
  hasMore: boolean;
  pageSize: number;
  total: number;
};

export type OperationsOption = {
  value: string;
  label: string;
};

export type WorkflowSort =
  | "activity_desc"
  | "filename_asc"
  | "status_asc"
  | "client_asc";

export type WorkflowOperationsFilters = {
  search: string;
  client: string;
  mainOrderId: string;
  orderId: string;
  category: string;
  status: string;
  designer: string;
  qc: string;
  priority: "all" | "true" | "false";
  issueStatus: string;
  filename: string;
  sort: WorkflowSort;
  cursor: string | null;
  pageSize: number;
};

export type WorkflowOperationsRow = {
  id: string;
  orderId: string;
  mainOrderId: string | null;
  clientName: string | null;
  mainOrderName: string;
  orderName: string;
  category: string | null;
  fileName: string;
  baseName: string;
  status: string;
  designerName: string | null;
  qcName: string | null;
  isPriority: boolean;
  hasFinalQc: boolean;
  hasWrongFolderStatus: boolean;
  issueCount: number;
  issueStatuses: string[];
  currentFolder: string | null;
  currentFolderType: string | null;
  lastActivityAt: string;
};

export type WorkflowOperationsResponse = {
  rows: WorkflowOperationsRow[];
  page: OperationsPageInfo;
  filters: WorkflowOperationsFilters;
  options?: {
    clients: OperationsOption[];
    mainOrders: OperationsOption[];
    categories: OperationsOption[];
    designers: OperationsOption[];
    qcs: OperationsOption[];
  };
  generatedAt: string;
};

export type OrderSort =
  | "registered_desc"
  | "activity_desc"
  | "client_asc"
  | "progress_desc";

export type OrderOperationsFilters = {
  search: string;
  client: string;
  category: string;
  status: string;
  priority: "all" | "true" | "false";
  issueStatus: string;
  deliveryState: string;
  sort: OrderSort;
  cursor: string | null;
  pageSize: number;
};

export type OrderOperationsRow = {
  id: string;
  isOrphan: boolean;
  clientName: string | null;
  mainOrderName: string;
  status: string;
  registeredAt: string;
  categoryCount: number;
  categories: string[];
  totalImages: number;
  qcCompleted: number;
  qc2Completed: number;
  progress: number;
  isPriority: boolean;
  designers: string[];
  qcs: string[];
  activeIssueCount: number;
  lastActivityAt: string;
  deliveryState: string;
};

export type OrderOperationsResponse = {
  rows: OrderOperationsRow[];
  page: OperationsPageInfo;
  filters: OrderOperationsFilters;
  options?: {
    clients: OperationsOption[];
    categories: OperationsOption[];
  };
  generatedAt: string;
};

export type IssueSort = "opened_desc" | "severity_desc" | "status_asc";
export type IssueLifecycleStatus =
  | "all"
  | "open"
  | "acknowledged"
  | "resolved"
  | "ignored"
  | "legacy";

export type IssueOperationsFilters = {
  status: IssueLifecycleStatus;
  severity: string;
  type: string;
  client: string;
  orderId: string;
  owner: string;
  age: string;
  workDate: string;
  shiftId: string;
  sort: IssueSort;
  cursor: string | null;
  pageSize: number;
};

export type IssueOperationsRow = {
  id: string;
  issueType: string;
  severity: string;
  status: string;
  source: string;
  details: string | null;
  clientName: string | null;
  mainOrderId: string | null;
  mainOrderName: string | null;
  orderId: string | null;
  orderName: string | null;
  workflowItemId: string | null;
  fileName: string | null;
  openedAt: string;
  ageHours: number;
  owner: string | null;
  resolutionAt: string | null;
  resolutionReason: string | null;
  correlationId: string | null;
  isLegacy: boolean;
};

export type IssueOperationsResponse = {
  rows: IssueOperationsRow[];
  page: OperationsPageInfo;
  filters: IssueOperationsFilters;
  summary: Record<string, number>;
  options?: {
    clients: OperationsOption[];
    types: OperationsOption[];
    owners: OperationsOption[];
  };
  generatedAt: string;
};
