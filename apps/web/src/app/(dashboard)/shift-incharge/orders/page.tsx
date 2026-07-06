"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Copy, File, FileImage, FolderClosed } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Input,
  Label,
  PageHeader,
  ProgressBar,
  StatusBadge,
  SuccessAlert,
  useRealtime,
} from "@/components/ui";
import { DeleteOrderButton } from "@/components/delete-order-dialog";
import { OrderTargetBadges } from "@/components/order-target-badges";
import { clientFetchJson } from "@/lib/client-fetch";
import { formatCategoryStatusLabel } from "@/lib/order-progress";
import { WEEKLY_SHIFT_BY_EMPLOYEE_ID } from "@/lib/weekly-shift-roster";

interface ScanResult {
  imageCount: number;
  files: { fileName: string; relativePath: string }[];
  truncated?: boolean;
}

interface TreeEntry {
  name: string;
  path: string;
  relativePath: string;
  type: "file" | "folder";
  children?: TreeEntry[];
}

interface WorkflowItem {
  id: string;
  status: string;
  hasFinalQc?: boolean;
}

interface CategoryDisplay {
  primary: string;
  badges: string[];
  qcProgress: number;
  qcComplete: boolean;
  finalQcComplete: boolean;
  hasFinalQc: boolean;
}

interface Order {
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
  workflowItems: WorkflowItem[];
  display?: CategoryDisplay;
}

interface MainOrderDisplay {
  primary: string;
  badges: string[];
  qcProgress: number;
  allQcComplete: boolean;
  allFinalQcComplete: boolean;
  hasAnyFinalQc: boolean;
  readyToUpload: boolean;
}

interface MainOrder {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  finalDoneRootPath: string | null;
  status: string;
  readyToUploadAt: string | null;
  categories: Order[];
  display: MainOrderDisplay;
}

interface EmployeeOption {
  name: string;
  employeeId: string;
  designation: string;
  assignmentName: string;
  weeklyShiftLabel: string | null;
  weeklyShiftWeek: string | null;
  weeklyShiftStartsAt: string | null;
  weeklyShiftEndsAt: string | null;
  weeklyShiftRealtime: boolean;
}

function employeeShiftLabel(employee: EmployeeOption): string {
  return employee.weeklyShiftLabel ?? WEEKLY_SHIFT_BY_EMPLOYEE_ID[employee.employeeId] ?? "";
}

interface TargetTimeOption {
  id: string;
  clientName: string;
  imageCategory: string;
  targetMinutesPerImage: number;
  productionMinutesPerImage?: number | null;
  qcMinutesPerImage?: number | null;
}

function assignmentOptionMatches(employee: EmployeeOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const shift = employeeShiftLabel(employee);
  const compactQuery = q.replace(/[^a-z0-9]/g, "");
  return [
    employee.assignmentName,
    employee.name,
    employee.employeeId,
    employee.designation,
    shift,
  ].some((value) => {
    const normalized = value.toLowerCase();
    return normalized.includes(q) || normalized.replace(/[^a-z0-9]/g, "").includes(compactQuery);
  });
}

function EmployeeAssignmentInput({
  value,
  onChange,
  options,
  placeholder,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  options: EmployeeOption[];
  placeholder: string;
  onEnter: () => void;
}) {
  const [open, setOpen] = useState(false);
  const filteredOptions = useMemo(
    () => options.filter((employee) => assignmentOptionMatches(employee, value)),
    [options, value]
  );

  return (
    <div className="relative flex-1">
      <Input
        className="pr-9"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        placeholder={placeholder}
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), onEnter())}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-xs">
        v
      </span>
      {open && filteredOptions.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-card shadow-elevated text-foreground">
          {filteredOptions.map((employee) => {
            const shift = employeeShiftLabel(employee) || "Shift not listed";
            const shiftTiming =
              employee.weeklyShiftStartsAt && employee.weeklyShiftEndsAt
                ? `${new Date(employee.weeklyShiftStartsAt).toLocaleString()} - ${new Date(
                    employee.weeklyShiftEndsAt
                  ).toLocaleString()}`
                : "";
            return (
              <button
                key={`${employee.employeeId}-${employee.assignmentName}`}
                type="button"
                className="w-full px-3 py-2.5 text-left bg-card hover:bg-card-hover focus:bg-card-hover focus:outline-none border-b border-border/60 last:border-b-0"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(employee.assignmentName);
                  setOpen(false);
                }}
              >
                <span className="block text-sm font-medium text-foreground">{employee.assignmentName}</span>
                <span className="block text-xs text-muted-foreground mt-0.5">
                  {employee.employeeId} - {employee.designation} - {shift}
                  {shiftTiming ? ` - ${shiftTiming}` : ""}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function EmployeeAssignmentDatalists({
  designerOptions,
  qcOptions,
}: {
  designerOptions: EmployeeOption[];
  qcOptions: EmployeeOption[];
}) {
  return (
    <>
      <datalist id="designer-assignment-options">
        {designerOptions.map((employee) => (
          <option
            key={`${employee.employeeId}-designer`}
            value={employee.assignmentName}
            label={`${employee.employeeId} - ${employee.designation}`}
          />
        ))}
      </datalist>
      <datalist id="qc-assignment-options">
        {qcOptions.map((employee) => (
          <option
            key={`${employee.employeeId}-qc`}
            value={employee.assignmentName}
            label={`${employee.employeeId} - ${employee.designation}`}
          />
        ))}
      </datalist>
    </>
  );
}

function collectFolderPaths(entries: TreeEntry[]): string[] {
  return entries.flatMap((entry) => [
    ...(entry.type === "folder" ? [entry.path] : []),
    ...(entry.children ? collectFolderPaths(entry.children) : []),
  ]);
}

export default function OrdersPage() {
  const [mainFolderName, setMainFolderName] = useState("");
  const [mainFolderPath, setMainFolderPath] = useState("");
  const [finalDonePath, setFinalDonePath] = useState("");
  const [mainTree, setMainTree] = useState<TreeEntry[]>([]);
  const [expandedTreePaths, setExpandedTreePaths] = useState<Set<string>>(new Set());
  const [treeLoading, setTreeLoading] = useState(false);
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [orderCategoryPath, setOrderCategoryPath] = useState("");
  const [orderCategoryName, setOrderCategoryName] = useState("");
  const [isPriority, setIsPriority] = useState(false);
  const [clientName, setClientName] = useState("");
  const [imageCategory, setImageCategory] = useState("");
  const [productionMinutes, setProductionMinutes] = useState(15);
  const [qcMinutes, setQcMinutes] = useState(15);
  const [clientAverageMinutes, setClientAverageMinutes] = useState(15);
  const [designerInput, setDesignerInput] = useState("");
  const [qcInput, setQcInput] = useState("");
  const [designers, setDesigners] = useState<string[]>([]);
  const [qcs, setQcs] = useState<string[]>([]);
  const [designerOptions, setDesignerOptions] = useState<EmployeeOption[]>([]);
  const [qcOptions, setQcOptions] = useState<EmployeeOption[]>([]);
  const [targetTimes, setTargetTimes] = useState<TargetTimeOption[]>([]);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [mainOrders, setMainOrders] = useState<MainOrder[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadWarning, setLoadWarning] = useState("");

  const fetchOrders = useCallback(async () => {
    const result = await clientFetchJson<{ orders?: Order[]; mainOrders?: MainOrder[] }>("/api/orders");
    if (result.ok) {
      setMainOrders(result.data.mainOrders ?? []);
      setLoadWarning("");
    } else {
      setLoadWarning(result.error);
    }
  }, []);

  const reconcileOrders = useCallback(
    async (orderId?: string) => {
      setRefreshing(true);
      try {
        const result = await clientFetchJson<{ synced?: number }>("/api/orders/reconcile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(orderId ? { orderId } : {}),
        });
        if (result.ok) {
          await fetchOrders();
        } else {
          setLoadWarning(result.error);
        }
      } finally {
        setRefreshing(false);
      }
    },
    [fetchOrders]
  );

  const loadOrdersWithSync = useCallback(
    async (orderId?: string) => {
      await reconcileOrders(orderId);
    },
    [reconcileOrders]
  );

  const loadOrdersLive = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchOrders();
    } finally {
      setRefreshing(false);
    }
  }, [fetchOrders]);

  useEffect(() => {
    void fetchOrders();
    void reconcileOrders();
  }, [fetchOrders, reconcileOrders]);

  useEffect(() => {
    async function loadEmployeeOptions() {
      const [designerResult, qcResult] = await Promise.all([
        clientFetchJson<{ employees?: EmployeeOption[] }>("/api/employees?role=designer"),
        clientFetchJson<{ employees?: EmployeeOption[] }>("/api/employees?role=qc"),
      ]);
      if (designerResult.ok) setDesignerOptions(designerResult.data.employees ?? []);
      if (qcResult.ok) setQcOptions(qcResult.data.employees ?? []);
    }

    void loadEmployeeOptions();
  }, []);

  useEffect(() => {
    async function loadTargetTimes() {
      const result = await clientFetchJson<{ targetTimes?: TargetTimeOption[] }>("/api/client-target-times");
      if (result.ok) setTargetTimes(result.data.targetTimes ?? []);
    }

    void loadTargetTimes();
  }, []);

  useRealtime(loadOrdersLive);

  const clientOptions = useMemo(
    () => [...new Set(targetTimes.map((row) => row.clientName))].sort((a, b) => a.localeCompare(b)),
    [targetTimes]
  );

  const categoryOptions = useMemo(
    () =>
      targetTimes
        .filter((row) => row.clientName.toLowerCase() === clientName.toLowerCase())
        .sort((a, b) => a.imageCategory.localeCompare(b.imageCategory)),
    [targetTimes, clientName]
  );

  const selectedTargetTime = useMemo(
    () =>
      targetTimes.find(
        (row) =>
          row.clientName.toLowerCase() === clientName.toLowerCase() &&
          row.imageCategory.toLowerCase() === imageCategory.toLowerCase()
      ) ?? null,
    [targetTimes, clientName, imageCategory]
  );

  function handleMainPathChange(nextPath: string) {
    setMainFolderPath(nextPath);
    const base = nextPath.split(/[/\\]/).filter(Boolean).pop();
    if (base) {
      setMainFolderName(base);
    }
    setMainTree([]);
    setExpandedTreePaths(new Set());
    setCategoryFormOpen(false);
    setOrderCategoryPath("");
    setOrderCategoryName("");
    setScan(null);
  }

  function handleCategoryPathChange(nextPath: string) {
    setOrderCategoryPath(nextPath);
    const base = nextPath.split(/[/\\]/).filter(Boolean).pop();
    setOrderCategoryName(base ?? "");
    setScan(null);
  }

  async function loadMainTree() {
    setTreeLoading(true);
    setError("");
    const res = await fetch("/api/orders/tree", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderPath: mainFolderPath }),
    });
    const data = await res.json();
    setTreeLoading(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setMainFolderName(data.folderName ?? mainFolderName);
    const tree = (data.tree ?? []) as TreeEntry[];
    setMainTree(tree);
    setExpandedTreePaths(new Set(collectFolderPaths(tree)));
  }

  function toggleTreePath(folderPath: string) {
    setExpandedTreePaths((current) => {
      const next = new Set(current);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  }

  async function handleScanCategory() {
    setScanning(true);
    setError("");
    const res = await fetch("/api/orders/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderPath: orderCategoryPath }),
    });
    const data = await res.json();
    setScanning(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setScan(data);
    if (data.folderName) {
      setOrderCategoryName(data.folderName);
    }
  }

  function addDesigner() {
    const name = designerInput.trim();
    if (name && !designers.includes(name)) {
      setDesigners([...designers, name]);
      setDesignerInput("");
    }
  }

  function addQc() {
    const name = qcInput.trim();
    if (name && !qcs.includes(name)) {
      setQcs([...qcs, name]);
      setQcInput("");
    }
  }

  function handleClientChange(nextClientName: string) {
    setClientName(nextClientName);
    setImageCategory("");
    setScan(null);
  }

  function handleCategoryChange(nextImageCategory: string) {
    setImageCategory(nextImageCategory);
    const target = targetTimes.find(
      (row) =>
        row.clientName.toLowerCase() === clientName.toLowerCase() &&
        row.imageCategory.toLowerCase() === nextImageCategory.toLowerCase()
    );
    if (target) {
      setProductionMinutes(target.productionMinutesPerImage ?? target.targetMinutesPerImage / 2);
      setQcMinutes(target.qcMinutesPerImage ?? target.targetMinutesPerImage / 2);
      setClientAverageMinutes(target.targetMinutesPerImage);
    }
  }

  async function handlePush() {
    setPushing(true);
    setError("");
    setSuccess("");
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mainFolderPath,
        mainFolderName,
        finalDonePath,
        orderCategoryPath,
        orderCategoryName,
        folderName: `${mainFolderName} - ${orderCategoryName}`,
        clientName,
        imageCategory,
        avgEditMinutes: clientAverageMinutes,
        productionMinutes,
        qcMinutes,
        designerNames: designers,
        qcNames: qcs,
        isPriority,
      }),
    });
    const data = await res.json();
    setPushing(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setSuccess(`Order "${data.order.folderName}" pushed to production`);
    setCategoryFormOpen(false);
    setOrderCategoryPath("");
    setOrderCategoryName("");
    setIsPriority(false);
    setImageCategory("");
    setDesigners([]);
    setQcs([]);
    setScan(null);
    loadOrdersWithSync();
  }

  async function setOrderPriority(orderId: string, nextPriority: boolean) {
    setError("");
    const result = await clientFetchJson(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set_priority", isPriority: nextPriority }),
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await loadOrdersWithSync();
  }

  async function removeAssignment(orderId: string, assignmentId: string, assignmentType: "designer" | "qc" = "designer") {
    const res = await fetch(`/api/orders/${orderId}/assignments`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId, assignmentType }),
    });
    if (res.ok) loadOrdersWithSync(orderId);
  }

  async function assignToExisting(orderId: string, names: string[], assignmentType: "designer" | "qc" = "designer") {
    await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        assignmentType === "qc"
          ? { existingOrderId: orderId, qcNames: names }
          : { existingOrderId: orderId, designerNames: names }
      ),
    });
    loadOrdersWithSync(orderId);
  }

  async function markMainReadyToUpload(mainOrderId: string) {
    if (mainOrderId.startsWith("orphan-")) return;
    setError("");
    const result = await clientFetchJson(`/api/main-orders/${mainOrderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ready_to_upload" }),
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await loadOrdersWithSync();
  }

  return (
    <div className="w-full space-y-8 animate-fade-in">
      <EmployeeAssignmentDatalists designerOptions={designerOptions} qcOptions={qcOptions} />
      <PageHeader
        title="Orders"
        description="Create orders, assign designers and QC, and manage active order setup"
        badge={
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-success-muted text-success border border-success/20">
            <span
              className={`w-1.5 h-1.5 rounded-full bg-success ${refreshing ? "animate-ping" : "animate-pulse"}`}
            />
            {refreshing ? "Updating..." : "Live"}
          </span>
        }
      />
      {loadWarning && (
        <p className="text-warning text-xs -mt-4">
          Could not refresh data: {loadWarning}. Will retry on next event...
        </p>
      )}

      <Card className="w-full space-y-5">
        <CardHeader>
          <CardTitle>Main Order</CardTitle>
        </CardHeader>
        {error && <ErrorState message={error} />}
        {success && <SuccessAlert message={success} />}
        <div className="grid gap-5 xl:grid-cols-[minmax(240px,0.8fr)_minmax(520px,1.4fr)]">
          <div className="space-y-4">
            <div>
              <Label>Main order name</Label>
              <Input
                value={mainFolderName}
                onChange={(e) => setMainFolderName(e.target.value)}
                placeholder="FN_Summer_2026"
              />
            </div>
            <div>
              <Label>Client</Label>
              <select
                className="input-base"
                value={clientName}
                onChange={(e) => handleClientChange(e.target.value)}
              >
                <option value="">Select client</option>
                {clientOptions.map((client) => (
                  <option key={client} value={client}>
                    {client}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => setCategoryFormOpen(true)}
              disabled={!mainFolderPath || !clientName}
            >
              Add Order Category
            </Button>
          </div>

          <div className="space-y-3 min-w-0">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div>
                <Label>Main order folder path</Label>
                <Input
                  className="font-mono"
                  value={mainFolderPath}
                  onChange={(e) => handleMainPathChange(e.target.value)}
                  placeholder="E:\Production\FN_Summer_2026"
                />
              </div>
              <Button
                className="w-full sm:w-auto"
                variant="secondary"
                onClick={loadMainTree}
                disabled={!mainFolderPath || treeLoading}
                loading={treeLoading}
              >
                {treeLoading ? "Loading..." : "Load tree"}
              </Button>
            </div>
            <div>
              <Label>_Final Done folder path</Label>
              <Input
                className="font-mono"
                value={finalDonePath}
                onChange={(e) => setFinalDonePath(e.target.value)}
                placeholder="E:\Production\_Final Done"
              />
            </div>

            {mainTree.length > 0 && (
              <div className="rounded-lg border border-border/70 bg-background/60 p-3 max-h-[520px] overflow-auto shadow-inner">
                <TreeList entries={mainTree} expandedPaths={expandedTreePaths} onToggle={toggleTreePath} />
              </div>
            )}
          </div>
        </div>
      </Card>

      {categoryFormOpen && (
        <Card className="w-full space-y-5">
          <CardHeader>
            <CardTitle>Order Category</CardTitle>
          </CardHeader>
          <div className="grid gap-4 xl:grid-cols-[minmax(360px,1.4fr)_minmax(220px,0.8fr)_auto] xl:items-end">
            <div>
              <Label>Order category path</Label>
              <Input
                className="font-mono"
                value={orderCategoryPath}
                onChange={(e) => handleCategoryPathChange(e.target.value)}
                placeholder={`${mainFolderPath}\\Category`}
              />
            </div>
            <div>
              <Label>Order category folder name</Label>
              <Input value={orderCategoryName} onChange={(e) => setOrderCategoryName(e.target.value)} />
            </div>
            <Button
              className="w-full xl:w-auto"
              variant="secondary"
              onClick={handleScanCategory}
              disabled={!orderCategoryPath || scanning}
              loading={scanning}
            >
              {scanning ? "Scanning..." : "Scan category"}
            </Button>
          </div>

          {scan && (
            <div className="text-sm text-muted px-3 py-2 rounded-lg bg-primary-muted border border-primary/15">
              Found <strong className="text-foreground">{scan.imageCount}</strong> tracked image files
              {scan.truncated && " (showing first 100)"}
            </div>
          )}

          <div className="grid gap-4 xl:grid-cols-[minmax(240px,1fr)_repeat(3,minmax(150px,0.5fr))] xl:items-end">
            <div>
              <Label hint="Loaded from the selected client's target-time categories">Order category</Label>
              <select
                className="input-base"
                value={imageCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
                disabled={!clientName}
              >
                <option value="">Select category</option>
                {categoryOptions.map((category) => (
                  <option key={category.id} value={category.imageCategory}>
                    {category.imageCategory}
                  </option>
                ))}
              </select>
            </div>
            <StepperInput label="Production time" value={productionMinutes} onChange={setProductionMinutes} />
            <StepperInput label="QC time" value={qcMinutes} onChange={setQcMinutes} />
            <StepperInput
              label="Client average"
              value={clientAverageMinutes}
              onChange={setClientAverageMinutes}
              hint={
                selectedTargetTime
                  ? `Master data: ${selectedTargetTime.targetMinutesPerImage} min/image`
                  : "Used as order average"
              }
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
          <div>
              <Label>Assigned designers</Label>
              <div className="flex gap-2">
                <EmployeeAssignmentInput
                  value={designerInput}
                  onChange={setDesignerInput}
                  options={designerOptions}
                  placeholder="Search name or ID"
                  onEnter={addDesigner}
                />
                <Button type="button" variant="secondary" onClick={addDesigner}>
                  Add
                </Button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                {designers.map((d) => (
                  <DesignerTag key={d} name={d} onRemove={() => setDesigners(designers.filter((x) => x !== d))} />
                ))}
              </div>
          </div>
          <div>
              <Label>Assigned QC</Label>
              <div className="flex gap-2">
                <EmployeeAssignmentInput
                  value={qcInput}
                  onChange={setQcInput}
                  options={qcOptions}
                  placeholder="Search name or ID"
                  onEnter={addQc}
                />
                <Button type="button" variant="secondary" onClick={addQc}>
                  Add
                </Button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                {qcs.map((q) => (
                  <DesignerTag key={q} name={q} onRemove={() => setQcs(qcs.filter((x) => x !== q))} />
                ))}
              </div>
          </div>
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4 accent-current"
              checked={isPriority}
              onChange={(e) => setIsPriority(e.target.checked)}
            />
            Priority order category
          </label>
          <Button
            onClick={handlePush}
            disabled={
              !orderCategoryPath ||
              !orderCategoryName.trim() ||
              !clientName ||
              !imageCategory ||
              !scan ||
              !finalDonePath.trim()
            }
            loading={pushing}
          >
            {pushing ? "Pushing..." : "Push to Production"}
          </Button>
        </Card>
      )}

      <Card className="w-full">
        <CardHeader>
          <CardTitle>Registered Orders</CardTitle>
        </CardHeader>
        {mainOrders.length === 0 ? (
          <EmptyState message="No orders registered yet" />
        ) : (
          <div className="space-y-4">
            {mainOrders.map((main) => (
              <MainOrderPanel
                key={main.id}
                mainOrder={main}
                onAssign={assignToExisting}
                onRemoveAssignment={removeAssignment}
                onReadyToUpload={markMainReadyToUpload}
                onPriorityChange={setOrderPriority}
                onDeleted={loadOrdersWithSync}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function TreeList({
  entries,
  expandedPaths,
  onToggle,
  depth = 0,
}: {
  entries: TreeEntry[];
  expandedPaths: Set<string>;
  onToggle: (folderPath: string) => void;
  depth?: number;
}) {
  async function copyPath(filePath: string) {
    await navigator.clipboard?.writeText(filePath);
  }

  return (
    <div className={depth === 0 ? "space-y-0.5 text-sm" : "ml-5 border-l border-border/70 pl-4 space-y-0.5"}>
      {entries.map((entry) => {
        const isFolder = entry.type === "folder";
        const isExpanded = isFolder && expandedPaths.has(entry.path);
        const hasChildren = !!entry.children?.length;

        return (
          <div key={entry.path} className="relative">
            {depth > 0 && <span className="absolute -left-4 top-4 h-px w-3 bg-border/70" />}
            <div
              className={[
                "group flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5",
                isFolder ? "hover:bg-card-hover" : "text-muted-foreground hover:bg-background/60",
              ].join(" ")}
            >
              {isFolder ? (
                <button
                  type="button"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                  onClick={() => onToggle(entry.path)}
                  aria-label={`${isExpanded ? "Collapse" : "Expand"} ${entry.name}`}
                >
                  {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
              ) : (
                <span className="h-6 w-6 shrink-0" />
              )}
              <span className="shrink-0">
                {isFolder ? (
                  <FolderClosed className="h-4 w-4 text-warning" />
                ) : entry.name.match(/\.(jpg|jpeg|png|gif|bmp|webp|tif|tiff|psd)$/i) ? (
                  <FileImage className="h-4 w-4 text-primary" />
                ) : (
                  <File className="h-4 w-4 text-muted-foreground" />
                )}
              </span>
              <button
                type="button"
                className={isFolder ? "shrink-0 font-medium text-foreground" : "shrink-0 text-left"}
                onClick={() => isFolder && onToggle(entry.path)}
                disabled={!isFolder}
              >
                {entry.name}
              </button>
              {isFolder && (
                <>
                  <span className="text-muted-foreground">-</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{entry.path}</span>
                  <button
                    type="button"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                    onClick={() => copyPath(entry.path)}
                    title="Copy folder path"
                    aria-label={`Copy path for ${entry.name}`}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
            {hasChildren && isExpanded && (
              <TreeList
                entries={entry.children ?? []}
                expandedPaths={expandedPaths}
                onToggle={onToggle}
                depth={depth + 1}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function StepperInput({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
}) {
  function setNext(next: number) {
    onChange(Math.max(1, Number.isFinite(next) ? next : 1));
  }

  return (
    <div>
      <Label hint={hint}>{label}</Label>
      <div className="flex">
        <Button type="button" variant="secondary" className="rounded-r-none px-3" onClick={() => setNext(value - 1)}>
          -
        </Button>
        <Input
          type="number"
          min={1}
          className="rounded-none text-center"
          value={value}
          onChange={(e) => setNext(Number(e.target.value))}
        />
        <Button type="button" variant="secondary" className="rounded-l-none px-3" onClick={() => setNext(value + 1)}>
          +
        </Button>
      </div>
    </div>
  );
}

function DesignerTag({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary-muted text-primary text-xs font-medium border border-primary/15">
      {name}
      <button
        type="button"
        onClick={onRemove}
        className="w-4 h-4 rounded-full hover:bg-primary/20 flex items-center justify-center text-xs leading-none transition-colors"
        aria-label={`Remove ${name}`}
      >
        x
      </button>
    </span>
  );
}

function MainOrderPanel({
  mainOrder,
  onAssign,
  onRemoveAssignment,
  onReadyToUpload,
  onPriorityChange,
  onDeleted,
}: {
  mainOrder: MainOrder;
  onAssign: (id: string, names: string[], assignmentType?: "designer" | "qc") => void;
  onRemoveAssignment: (orderId: string, assignmentId: string, assignmentType?: "designer" | "qc") => void;
  onReadyToUpload: (mainOrderId: string) => void;
  onPriorityChange: (orderId: string, isPriority: boolean) => void | Promise<void>;
  onDeleted: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const sortedCategories = [...mainOrder.categories].sort((a, b) => {
    if (a.isPriority !== b.isPriority) return Number(b.isPriority) - Number(a.isPriority);
    return (a.orderCategoryName ?? a.folderName).localeCompare(b.orderCategoryName ?? b.folderName);
  });
  const canUpload =
    !mainOrder.id.startsWith("orphan-") &&
    mainOrder.display.allFinalQcComplete &&
    mainOrder.status !== "ready_to_upload";

  return (
    <div className="border border-border/70 rounded-xl overflow-hidden bg-background/30">
      <div className="px-4 py-4 border-b border-border/50 bg-card/40">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              className="flex items-center gap-2 text-left"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              <span className="font-semibold text-foreground">{mainOrder.mainFolderName}</span>
            </button>
            <div className="text-xs text-muted-foreground font-mono truncate mt-1 ml-6">
              {mainOrder.mainFolderPath}
            </div>
            {mainOrder.clientName && (
              <div className="text-xs text-muted mt-1 ml-6">Client: {mainOrder.clientName}</div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mainOrder.display.badges.map((badge) => (
              <StatusBadge
                key={badge}
                status={
                  badge === "QC Completed"
                    ? "qc_completed"
                    : badge === "Final QC"
                      ? "final_qc"
                      : badge === "Ready To Upload"
                        ? "ready_to_upload"
                        : badge === "In Progress"
                          ? "in_progress"
                          : badge === "Not Started"
                            ? "not_started"
                            : badge
                }
              />
            ))}
            {canUpload && (
              <Button size="sm" onClick={() => onReadyToUpload(mainOrder.id)}>
                Ready to Upload
              </Button>
            )}
          </div>
        </div>
        <div className="mt-3 ml-6 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Main order progress</span>
            <span>{mainOrder.display.qcProgress}%</span>
          </div>
          <ProgressBar value={mainOrder.display.qcProgress} />
          <div className="text-xs text-muted-foreground">
            {mainOrder.categories.length} category order{mainOrder.categories.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      {expanded && (
        <div className="p-3 space-y-2">
          {sortedCategories.map((order) => (
            <RegisteredOrderCard
              key={order.id}
              order={order}
              nested
              onAssign={onAssign}
              onRemoveAssignment={onRemoveAssignment}
              onPriorityChange={onPriorityChange}
              onDeleted={onDeleted}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RegisteredOrderCard({
  order,
  nested = false,
  onAssign,
  onRemoveAssignment,
  onPriorityChange,
  onDeleted,
}: {
  order: Order;
  nested?: boolean;
  onAssign: (id: string, names: string[], assignmentType?: "designer" | "qc") => void;
  onRemoveAssignment: (orderId: string, assignmentId: string, assignmentType?: "designer" | "qc") => void;
  onPriorityChange: (orderId: string, isPriority: boolean) => void | Promise<void>;
  onDeleted: () => void;
}) {
  const [name, setName] = useState("");
  const [qcName, setQcName] = useState("");
  const [savingPriority, setSavingPriority] = useState(false);
  const display = order.display;
  const qcProgress = display?.qcProgress ?? 0;
  const statusLabel = display ? formatCategoryStatusLabel(display) : order.status.replace(/_/g, " ");

  async function handlePriorityChange(checked: boolean) {
    setSavingPriority(true);
    try {
      await onPriorityChange(order.id, checked);
    } finally {
      setSavingPriority(false);
    }
  }

  return (
    <div
      className={[
        "border rounded-lg p-4 bg-background/40 flex flex-wrap items-center justify-between gap-3 transition-colors hover:border-border",
        order.isPriority ? "border-amber-300/80 bg-amber-50/30" : "border-border/60",
        nested ? "ml-2" : "",
      ].join(" ")}
    >
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="font-medium">{order.orderCategoryName ?? order.folderName}</div>
          {order.isPriority && <StatusBadge status="priority" />}
        </div>
        {nested && order.folderName !== (order.orderCategoryName ?? order.folderName) && (
          <div className="text-xs text-muted-foreground">{order.folderName}</div>
        )}
        <div className="text-xs text-muted-foreground font-mono truncate mt-0.5">{order.folderPath}</div>
        <div className="text-xs mt-2 flex flex-wrap items-center gap-2">
          <span className="text-muted">{order.totalImageCount} images</span>
          <OrderTargetBadges order={order} />
          <StatusBadge
            status={
              display?.hasFinalQc && display.qcComplete
                ? "qc_completed_final_qc"
                : display?.qcComplete
                  ? "qc_completed"
                  : order.status
            }
          />
          <span className="text-muted">{statusLabel}</span>
        </div>
        <div className="mt-2 max-w-xs">
          <div className="flex justify-between text-xs text-muted-foreground mb-1">
            <span>Progress</span>
            <span>{qcProgress}%</span>
          </div>
          <ProgressBar value={qcProgress} />
        </div>
        <div className="mt-2.5">
          <span className="text-xs text-muted-foreground">Assigned designers:</span>
          {order.assignedDesigners.length === 0 ? (
            <span className="text-xs text-muted-foreground ml-1">-</span>
          ) : (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {order.assignedDesigners.map((d) => (
                <DesignerTag
                  key={d.id}
                  name={d.designerName}
                  onRemove={() => onRemoveAssignment(order.id, d.id, "designer")}
                />
              ))}
            </div>
          )}
        </div>
        <div className="mt-2.5">
          <span className="text-xs text-muted-foreground">Assigned QC:</span>
          {order.assignedQcs.length === 0 ? (
            <span className="text-xs text-muted-foreground ml-1">-</span>
          ) : (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {order.assignedQcs.map((q) => (
                <DesignerTag
                  key={q.id}
                  name={q.qcName}
                  onRemove={() => onRemoveAssignment(order.id, q.id, "qc")}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-3 shrink-0">
        <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            className="h-4 w-4 accent-current"
            checked={!!order.isPriority}
            disabled={savingPriority}
            onChange={(e) => void handlePriorityChange(e.target.checked)}
          />
          {savingPriority ? "Saving priority…" : "Priority"}
        </label>
        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
        <Input
          className="w-36"
          placeholder="Add designer"
          list="designer-assignment-options"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            if (name.trim()) {
              onAssign(order.id, [name.trim()]);
              setName("");
            }
          }}
        >
          Assign
        </Button>
        <Input
          className="w-40"
          placeholder="Add QC"
          list="qc-assignment-options"
          value={qcName}
          onChange={(e) => setQcName(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            if (qcName.trim()) {
              onAssign(order.id, [qcName.trim()], "qc");
              setQcName("");
            }
          }}
        >
          Assign QC
        </Button>
        <DeleteOrderButton orderId={order.id} folderName={order.folderName} onDeleted={onDeleted} />
        </div>
      </div>
    </div>
  );
}
