"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, ChevronRight, File, FileImage, FolderClosed } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  CopyPathButton,
  ErrorState,
  Input,
  Label,
  PathWithCopy,
  PriorityToggle,
  SuccessAlert,
} from "@/components/ui";
import { OrderOverview } from "@/components/orders/order-overview";
import { RegisteredOrdersSection } from "@/components/orders/registered-orders-section";
import {
  TeamAssignmentPanel,
  type TeamAssignmentEmployee,
} from "@/components/orders/team-assignment-panel";
import { clientFetchJson } from "@/lib/client-fetch";
import { cn } from "@/lib/utils";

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

type EmployeeOption = TeamAssignmentEmployee;

interface TargetTimeOption {
  id: string;
  clientName: string;
  imageCategory: string;
  targetMinutesPerImage: number;
  productionMinutesPerImage?: number | null;
  qcMinutesPerImage?: number | null;
}

function collectFolderPaths(entries: TreeEntry[]): string[] {
  return entries.flatMap((entry) => [
    ...(entry.type === "folder" ? [entry.path] : []),
    ...(entry.children ? collectFolderPaths(entry.children) : []),
  ]);
}

export default function OrdersPage() {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<"create" | "overview">(() =>
    searchParams.get("tab") === "overview" ? "overview" : "create"
  );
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
  const [registeredOrdersRefreshKey, setRegisteredOrdersRefreshKey] = useState(0);

  useEffect(() => {
    setActiveTab(searchParams.get("tab") === "overview" ? "overview" : "create");
  }, [searchParams]);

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
    setRegisteredOrdersRefreshKey((key) => key + 1);
    void clientFetchJson("/api/orders/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  }

  return (
    <div className="w-full space-y-5 animate-fade-in">

      <div className="flex flex-wrap items-end gap-6 border-b border-border/60 pb-3">
        {(
          [
            { id: "create" as const, label: "Create Order" },
            { id: "overview" as const, label: "Order Overview" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "text-2xl font-semibold tracking-tight border-b-2 -mb-3 pb-3 transition-colors",
              activeTab === tab.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "overview" ? (
        <OrderOverview />
      ) : (
        <>
      {error && <ErrorState message={error} />}
      {success && <SuccessAlert message={success} />}
      <Card className="w-full space-y-5">
        <CardHeader>
          <CardTitle>Main Order</CardTitle>
        </CardHeader>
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
                <div className="flex items-center gap-1.5">
                  <Input
                    className="min-w-0 flex-1 font-mono"
                    value={mainFolderPath}
                    onChange={(e) => handleMainPathChange(e.target.value)}
                    placeholder="E:\Production\FN_Summer_2026"
                  />
                  <CopyPathButton value={mainFolderPath} />
                </div>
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
              <div className="flex items-center gap-1.5">
                <Input
                  className="min-w-0 flex-1 font-mono"
                  value={finalDonePath}
                  onChange={(e) => setFinalDonePath(e.target.value)}
                  placeholder="E:\Production\_Final Done"
                />
                <CopyPathButton value={finalDonePath} />
              </div>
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
        <Card className="w-full !p-0 overflow-hidden">
          <CardHeader className="px-5 pt-5 pb-4 border-b border-border/60">
            <CardTitle>Order Category</CardTitle>
          </CardHeader>

          <div className="divide-y divide-border/60">
            <section className="px-5 py-4 space-y-3">
              <FormSectionLabel>Folder location</FormSectionLabel>
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(200px,0.6fr)_auto] lg:items-end">
                <div className="lg:col-span-1">
                  <Label>Order category path</Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      className="min-w-0 flex-1 font-mono"
                      value={orderCategoryPath}
                      onChange={(e) => handleCategoryPathChange(e.target.value)}
                      placeholder={`${mainFolderPath}\\Category`}
                    />
                    <CopyPathButton value={orderCategoryPath} />
                  </div>
                </div>
                <div>
                  <Label>Order category folder name</Label>
                  <Input value={orderCategoryName} onChange={(e) => setOrderCategoryName(e.target.value)} />
                </div>
                <Button
                  className="w-full lg:w-auto"
                  variant="secondary"
                  onClick={handleScanCategory}
                  disabled={!orderCategoryPath || scanning}
                  loading={scanning}
                >
                  {scanning ? "Scanning..." : "Scan Folder"}
                </Button>
              </div>
              {scan && (
                <div className="text-sm text-muted px-3 py-2 rounded-lg bg-primary-muted border border-primary/15">
                  Found <strong className="text-foreground">{scan.imageCount}</strong> tracked image files
                  {scan.truncated && " (showing first 100)"}
                </div>
              )}
            </section>

            <section className="px-5 py-4">
              <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] xl:items-start">
                <div className="min-w-0 space-y-2">
                  <FormSectionLabel>Assignments</FormSectionLabel>
                  <TeamAssignmentPanel
                    designerOptions={designerOptions}
                    qcOptions={qcOptions}
                    designers={designers}
                    qcs={qcs}
                    onDesignersChange={setDesigners}
                    onQcsChange={setQcs}
                  />
                </div>

                <div className="min-w-0 space-y-3">
                  <FormSectionLabel>Category & target times</FormSectionLabel>
                  <div className="space-y-3 rounded-lg border border-border/60 bg-background/40 p-3">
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
                    <div className="grid gap-3 sm:grid-cols-3">
                      <StepperInput label="Production" value={productionMinutes} onChange={setProductionMinutes} />
                      <StepperInput label="QC time" value={qcMinutes} onChange={setQcMinutes} />
                      <StepperInput
                        label="Average"
                        value={clientAverageMinutes}
                        onChange={setClientAverageMinutes}
                        hint={
                          selectedTargetTime
                            ? `Master: ${selectedTargetTime.targetMinutesPerImage}m`
                            : undefined
                        }
                      />
                    </div>
                  </div>
                  <PriorityToggle checked={isPriority} onChange={setIsPriority} label="Priority" />
                </div>
              </div>
            </section>

            <div className="px-5 py-4 flex justify-end bg-muted/5">
              <Button
                className="w-full sm:w-auto sm:min-w-[200px]"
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
            </div>
          </div>
        </Card>
      )}

      <RegisteredOrdersSection refreshKey={registeredOrdersRefreshKey} />

        </>
      )}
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
                  <span className="shrink-0 text-muted-foreground">-</span>
                  <PathWithCopy path={entry.path} className="min-w-0 flex-1 self-center" />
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

function FormSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</div>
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
