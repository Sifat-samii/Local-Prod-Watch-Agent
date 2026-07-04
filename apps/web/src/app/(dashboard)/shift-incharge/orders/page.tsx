"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  StatusBadge,
  SuccessAlert,
  useRealtime,
} from "@/components/ui";
import { DeleteOrderButton } from "@/components/delete-order-dialog";
import { OrderTargetBadges } from "@/components/order-target-badges";
import { clientFetchJson } from "@/lib/client-fetch";
import { WEEKLY_SHIFT_BY_EMPLOYEE_ID } from "@/lib/weekly-shift-roster";

interface ScanResult {
  imageCount: number;
  files: { fileName: string; relativePath: string }[];
  truncated?: boolean;
}

interface WorkflowItem {
  id: string;
  status: string;
}

interface Order {
  id: string;
  folderName: string;
  folderPath: string;
  clientName: string | null;
  imageCategory: string | null;
  status: string;
  avgEditMinutes: number;
  totalImageCount: number;
  assignedDesigners: { id: string; designerName: string }[];
  assignedQcs: { id: string; qcName: string }[];
  workflowItems: WorkflowItem[];
}

interface EmployeeOption {
  name: string;
  employeeId: string;
  designation: string;
  assignmentName: string;
}

interface TargetTimeOption {
  id: string;
  clientName: string;
  imageCategory: string;
  targetMinutesPerImage: number;
}

function assignmentOptionMatches(employee: EmployeeOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const shift = WEEKLY_SHIFT_BY_EMPLOYEE_ID[employee.employeeId] ?? "";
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
            const shift = WEEKLY_SHIFT_BY_EMPLOYEE_ID[employee.employeeId] ?? "Shift not listed";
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

export default function OrdersPage() {
  const [folderName, setFolderName] = useState("");
  const [folderPath, setFolderPath] = useState("");
  const [clientName, setClientName] = useState("");
  const [imageCategory, setImageCategory] = useState("");
  const [avgEditMinutes, setAvgEditMinutes] = useState(15);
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
  const [registeredOrders, setRegisteredOrders] = useState<Order[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadWarning, setLoadWarning] = useState("");

  const fetchOrders = useCallback(async () => {
    const result = await clientFetchJson<{ orders?: Order[] }>("/api/orders");
    if (result.ok) {
      setRegisteredOrders(result.data.orders ?? []);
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

  function handlePathChange(nextPath: string) {
    setFolderPath(nextPath);
    const base = nextPath.split(/[/\\]/).filter(Boolean).pop();
    if (base && !folderName) {
      setFolderName(base);
    }
  }

  async function handleScan() {
    setScanning(true);
    setError("");
    const res = await fetch("/api/orders/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderPath }),
    });
    const data = await res.json();
    setScanning(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setScan(data);
    if (data.folderName && !folderName) {
      setFolderName(data.folderName);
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
  }

  function handleCategoryChange(nextImageCategory: string) {
    setImageCategory(nextImageCategory);
    const target = targetTimes.find(
      (row) =>
        row.clientName.toLowerCase() === clientName.toLowerCase() &&
        row.imageCategory.toLowerCase() === nextImageCategory.toLowerCase()
    );
    if (target) setAvgEditMinutes(target.targetMinutesPerImage);
  }

  async function handlePush() {
    setPushing(true);
    setError("");
    setSuccess("");
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        folderPath,
        folderName,
        clientName,
        imageCategory,
        avgEditMinutes,
        designerNames: designers,
        qcNames: qcs,
      }),
    });
    const data = await res.json();
    setPushing(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setSuccess(`Order "${data.order.folderName}" pushed to production`);
    setFolderPath("");
    setFolderName("");
    setClientName("");
    setImageCategory("");
    setDesigners([]);
    setQcs([]);
    setScan(null);
    loadOrdersWithSync();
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
          <CardTitle>New Order</CardTitle>
        </CardHeader>
        {error && <ErrorState message={error} />}
        {success && <SuccessAlert message={success} />}
        <div className="grid gap-4 xl:grid-cols-[minmax(220px,0.8fr)_minmax(360px,1.4fr)_auto] xl:items-end">
          <div>
            <Label hint="Display name for this order (e.g. client batch name)">Order folder name</Label>
            <Input
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="FN_Summer_2026"
            />
          </div>
          <div>
            <Label>Order folder path</Label>
            <Input
              className="font-mono"
              value={folderPath}
              onChange={(e) => handlePathChange(e.target.value)}
              placeholder="E:\Production\FN_Summer_2026"
            />
          </div>
          <div>
            <Button
              className="w-full xl:w-auto"
              variant="secondary"
              onClick={handleScan}
              disabled={!folderPath || scanning}
              loading={scanning}
            >
              {scanning ? "Scanning..." : "Preview scan"}
            </Button>
          </div>
        </div>
        {scan && (
          <div className="text-sm text-muted px-3 py-2 rounded-lg bg-primary-muted border border-primary/15">
            Found <strong className="text-foreground">{scan.imageCount}</strong> image files
            {scan.truncated && " (showing first 100)"}
          </div>
        )}
        <div className="grid gap-4 xl:grid-cols-[minmax(240px,1fr)_minmax(240px,1fr)_minmax(180px,auto)] xl:items-end">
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
          <div>
            <Label hint="Should match the image category folder name">Order category</Label>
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
          <div>
            <Label
              hint={
                selectedTargetTime
                  ? `Loaded from master data: ${selectedTargetTime.targetMinutesPerImage} min/image`
                  : "Editable fallback for this order"
              }
            >
              Average edit time (minutes)
            </Label>
            <Input
              type="number"
              min={1}
              className="w-full xl:w-36"
              value={avgEditMinutes}
              onChange={(e) => setAvgEditMinutes(Number(e.target.value))}
            />
          </div>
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
        <Button
          onClick={handlePush}
          disabled={!folderPath || !folderName.trim() || !clientName || !imageCategory}
          loading={pushing}
        >
          {pushing ? "Pushing..." : "Push to Production"}
        </Button>
      </Card>

      <Card className="w-full">
        <CardHeader>
          <CardTitle>Registered Orders</CardTitle>
        </CardHeader>
        {registeredOrders.length === 0 ? (
          <EmptyState message="No orders registered yet" />
        ) : (
          <div className="space-y-3">
            {registeredOrders.map((o) => (
              <RegisteredOrderCard
                key={o.id}
                order={o}
                onAssign={assignToExisting}
                onRemoveAssignment={removeAssignment}
                onDeleted={loadOrdersWithSync}
              />
            ))}
          </div>
        )}
      </Card>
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

function RegisteredOrderCard({
  order,
  onAssign,
  onRemoveAssignment,
  onDeleted,
}: {
  order: Order;
  onAssign: (id: string, names: string[], assignmentType?: "designer" | "qc") => void;
  onRemoveAssignment: (orderId: string, assignmentId: string, assignmentType?: "designer" | "qc") => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState("");
  const [qcName, setQcName] = useState("");
  return (
    <div className="border border-border/60 rounded-lg p-4 bg-background/40 flex flex-wrap items-center justify-between gap-3 transition-colors hover:border-border">
      <div className="flex-1 min-w-0">
        <div className="font-medium">{order.folderName}</div>
        <div className="text-xs text-muted-foreground font-mono truncate mt-0.5">{order.folderPath}</div>
        <div className="text-xs mt-2 flex flex-wrap items-center gap-2">
          <span className="text-muted">{order.totalImageCount} images</span>
          <OrderTargetBadges order={order} />
          <StatusBadge status={order.status} />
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
      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center shrink-0">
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
  );
}
