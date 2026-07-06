"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Clock, Layers, Search } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  StatusBadge,
} from "@/components/ui";
import { cn, formatMinutes } from "@/lib/utils";

interface CategoryOrderOption {
  id: string;
  folderName: string;
  orderCategoryName: string | null;
  imageCategory: string | null;
}

interface MainOrderOption {
  id: string;
  mainFolderName: string;
  clientName: string | null;
  status: string;
  readyToUploadAt: string | null;
  categoryCount: number;
  categoryOrders: CategoryOrderOption[];
}

interface BatchSummary {
  batchKey: string;
  assignee: string;
  batchSize: number;
  averageMinutes: number;
  targetMinutes: number | null;
  gapMinutes: number | null;
}

interface FileTimeBreakdown {
  workflowItemId: string;
  rawFileName: string;
  designerName: string | null;
  qcName: string | null;
  allocatedProductionMinutes: number | null;
  allocatedQc1Minutes: number | null;
  allocatedQc2Minutes: number | null;
  totalActualMinutes: number | null;
  targetTotalMinutes: number | null;
  gapTotalMinutes: number | null;
  gapProductionMinutes: number | null;
  productionBatchSize: number;
  qc1BatchSize: number;
  reliable: boolean;
}

interface CategoryReport {
  orderId: string;
  folderName: string;
  imageCategory: string | null;
  target: {
    productionMinutesPerImage: number;
    qcMinutesPerImage: number;
    targetMinutesPerImage: number;
  } | null;
  qc2MinutesPerFile: number | null;
  productionBatches: BatchSummary[];
  qc1Batches: BatchSummary[];
  files: FileTimeBreakdown[];
  summary: {
    averageActualMinutes: number | null;
    averageProductionMinutes: number | null;
    averageTargetMinutes: number | null;
    averageGapMinutes: number | null;
    slowFileCount: number;
  };
}

interface MainOrderReport {
  mainOrderId: string;
  mainFolderName: string;
  clientName: string | null;
  readyToUploadAt: string | null;
  totalImageCount: number;
  qc2MinutesPerFile: number | null;
  categories: CategoryReport[];
  summary: CategoryReport["summary"];
}

function StatCard({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: "danger" | "success" }) {
  return (
    <div className="border border-border/60 rounded-lg p-3 bg-background/40">
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div
        className={cn(
          "text-lg font-semibold tabular-nums",
          accent === "danger" ? "text-danger" : accent === "success" ? "text-success" : "text-foreground"
        )}
      >
        {value}
      </div>
      {sub && <div className="text-[10px] text-muted-foreground mt-1 leading-snug">{sub}</div>}
    </div>
  );
}

function gapLabel(minutes: number | null) {
  if (minutes == null) return "—";
  const sign = minutes > 0 ? "+" : "";
  return `${sign}${minutes.toFixed(2)} min`;
}

function BatchTable({ title, batches }: { title: string; batches: BatchSummary[] }) {
  if (batches.length === 0) return null;
  return (
    <div>
      <h4 className="text-sm font-semibold text-foreground mb-2">{title}</h4>
      <div className="overflow-x-auto rounded-lg border border-border/60">
        <table className="table-base text-xs">
          <thead>
            <tr>
              <th>Assignee</th>
              <th>Batch</th>
              <th>Avg time</th>
              <th>Target</th>
              <th>Gap</th>
            </tr>
          </thead>
          <tbody>
            {batches.map((batch) => (
              <tr key={batch.batchKey}>
                <td className="font-medium">{batch.assignee}</td>
                <td className="tabular-nums">{batch.batchSize} files</td>
                <td className="tabular-nums">{formatMinutes(batch.averageMinutes)}</td>
                <td className="tabular-nums">{batch.targetMinutes != null ? formatMinutes(batch.targetMinutes) : "—"}</td>
                <td
                  className={cn(
                    "tabular-nums font-medium",
                    (batch.gapMinutes ?? 0) > 0.01 ? "text-danger" : (batch.gapMinutes ?? 0) < -0.01 ? "text-success" : ""
                  )}
                >
                  {gapLabel(batch.gapMinutes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilterButton({
  active,
  onClick,
  title,
  subtitle,
  indent = false,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  subtitle?: string;
  indent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full text-left rounded-lg border px-3 py-2.5 transition-colors",
        indent && "ml-3 w-[calc(100%-0.75rem)]",
        active
          ? "border-primary/40 bg-primary-muted/30"
          : "border-border/60 hover:bg-background/60"
      )}
    >
      <div className="font-medium text-sm truncate">{title}</div>
      {subtitle && <div className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</div>}
    </button>
  );
}

function CategoryDetail({ category }: { category: CategoryReport }) {
  return (
    <div className="space-y-4 border-t border-border/50 pt-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{category.folderName}</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Category: {category.imageCategory ?? "—"}
          {category.target
            ? ` · Target ${formatMinutes(category.target.targetMinutesPerImage)} (prod ${formatMinutes(category.target.productionMinutesPerImage)} + QC ${formatMinutes(category.target.qcMinutesPerImage)})`
            : ""}
        </p>
      </div>

      <BatchTable title="Production batches" batches={category.productionBatches} />
      <BatchTable title="QC1 batches" batches={category.qc1Batches} />

      <div className="overflow-x-auto max-h-80 rounded-lg border border-border/60">
        <table className="table-base text-xs">
          <thead className="sticky top-0 bg-card z-10">
            <tr>
              <th>File</th>
              <th>Designer</th>
              <th>Prod</th>
              <th>QC1</th>
              <th>QC2</th>
              <th>Total</th>
              <th>Target</th>
              <th>Gap</th>
            </tr>
          </thead>
          <tbody>
            {category.files.map((file) => (
              <tr key={file.workflowItemId}>
                <td className="font-mono max-w-[140px] truncate" title={file.rawFileName}>
                  {file.rawFileName}
                </td>
                <td className="max-w-[100px] truncate">{file.designerName ?? "—"}</td>
                <td className="tabular-nums">
                  {file.allocatedProductionMinutes != null
                    ? `${formatMinutes(file.allocatedProductionMinutes)}${file.productionBatchSize > 1 ? ` (×${file.productionBatchSize})` : ""}`
                    : "—"}
                </td>
                <td className="tabular-nums">
                  {file.allocatedQc1Minutes != null
                    ? `${formatMinutes(file.allocatedQc1Minutes)}${file.qc1BatchSize > 1 ? ` (×${file.qc1BatchSize})` : ""}`
                    : "—"}
                </td>
                <td className="tabular-nums">
                  {file.allocatedQc2Minutes != null ? formatMinutes(file.allocatedQc2Minutes) : "—"}
                </td>
                <td className="tabular-nums font-medium">
                  {file.totalActualMinutes != null ? formatMinutes(file.totalActualMinutes) : "—"}
                </td>
                <td className="tabular-nums">
                  {file.targetTotalMinutes != null ? formatMinutes(file.targetTotalMinutes) : "—"}
                </td>
                <td
                  className={cn(
                    "tabular-nums font-medium",
                    (file.gapTotalMinutes ?? 0) > 0.01
                      ? "text-danger"
                      : (file.gapTotalMinutes ?? 0) < -0.01
                        ? "text-success"
                        : ""
                  )}
                >
                  {gapLabel(file.gapTotalMinutes)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TimeTrackingPage({ showClientRollup = false }: { showClientRollup?: boolean }) {
  const [mainOrders, setMainOrders] = useState<MainOrderOption[]>([]);
  const [clientRollup, setClientRollup] = useState<
    Array<{ clientName: string; avgGapMinutes: number | null; filesWithTiming: number }>
  >([]);
  const [search, setSearch] = useState("");
  const [selectedMainOrderId, setSelectedMainOrderId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [report, setReport] = useState<MainOrderReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);

  const loadMainOrders = useCallback(async () => {
    setLoading(true);
    const requests = [fetch("/api/analytics/time-tracking?list=mainOrders")];
    if (showClientRollup) {
      requests.push(fetch("/api/analytics/time-tracking?rollup=clients"));
    }
    const [ordersRes, rollupRes] = await Promise.all(requests);
    const data = await ordersRes.json();
    setMainOrders(data.mainOrders ?? []);
    if (rollupRes) {
      const rollupData = await rollupRes.json();
      setClientRollup(rollupData.clients ?? []);
    }
    setLoading(false);
  }, [showClientRollup]);

  const loadReport = useCallback(async (mainOrderId: string, silent = false) => {
    if (!silent) setReportLoading(true);
    const res = await fetch(`/api/analytics/time-tracking?mainOrderId=${encodeURIComponent(mainOrderId)}`);
    const data = await res.json();
    if (res.ok) setReport(data.report ?? null);
    if (!silent) setReportLoading(false);
  }, []);

  useEffect(() => {
    void loadMainOrders();
  }, [loadMainOrders]);

  useEffect(() => {
    if (selectedMainOrderId) void loadReport(selectedMainOrderId);
    else setReport(null);
  }, [selectedMainOrderId, loadReport]);

  const filteredMainOrders = mainOrders.filter((order) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      order.mainFolderName.toLowerCase().includes(q) ||
      (order.clientName?.toLowerCase().includes(q) ?? false) ||
      order.categoryOrders.some(
        (category) =>
          category.folderName.toLowerCase().includes(q) ||
          (category.orderCategoryName?.toLowerCase().includes(q) ?? false) ||
          (category.imageCategory?.toLowerCase().includes(q) ?? false)
      )
    );
  });

  const selectedMainOrder = mainOrders.find((order) => order.id === selectedMainOrderId) ?? null;

  const categoryOptions = useMemo(() => {
    if (!selectedMainOrder) return [];
    return selectedMainOrder.categoryOrders;
  }, [selectedMainOrder]);

  const visibleCategories = useMemo(() => {
    if (!report) return [];
    if (!selectedOrderId) return report.categories;
    return report.categories.filter((category) => category.orderId === selectedOrderId);
  }, [report, selectedOrderId]);

  const displaySummary = useMemo(() => {
    if (!report) return null;
    if (selectedOrderId) {
      return report.categories.find((category) => category.orderId === selectedOrderId)?.summary ?? null;
    }
    return report.summary;
  }, [report, selectedOrderId]);

  const displayTitle = selectedOrderId
    ? visibleCategories[0]?.folderName ?? "Category order"
    : report?.mainFolderName ?? "";

  function selectMainOrder(mainOrderId: string) {
    setSelectedMainOrderId(mainOrderId);
    setSelectedOrderId(null);
  }

  return (
    <div className="w-full space-y-6 animate-fade-in">
      <PageHeader
        title="Time Tracking"
        description="Production and QC timing compared to client category targets. Filter by main order or individual category order."
        badge={
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-primary-muted text-primary border border-primary/20">
            <Clock className="w-3.5 h-3.5" />
            Variance report
          </span>
        }
      />

      {showClientRollup && clientRollup.length > 0 ? (
        <Card className="p-4">
          <h3 className="text-sm font-semibold mb-1">Avg production gap by client</h3>
          <p className="text-xs text-muted-foreground mb-4">
            Clients ranked by average edit-time gap vs target (submitted files).
          </p>
          <div className="space-y-2">
            {clientRollup.slice(0, 12).map((row) => (
              <div
                key={row.clientName}
                className="grid grid-cols-[minmax(120px,1fr)_minmax(0,2fr)_80px] items-center gap-3 text-sm"
              >
                <span className="truncate font-medium">{row.clientName}</span>
                <div className="h-2 rounded-full bg-muted/40 overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      (row.avgGapMinutes ?? 0) > 0.5 ? "bg-red-500" : "bg-primary"
                    )}
                    style={{
                      width: `${Math.min(100, Math.max(8, ((row.avgGapMinutes ?? 0) / Math.max(...clientRollup.map((c) => c.avgGapMinutes ?? 0), 0.1)) * 100))}%`,
                    }}
                  />
                </div>
                <span
                  className={cn(
                    "text-right tabular-nums text-xs font-medium",
                    (row.avgGapMinutes ?? 0) > 0.5 ? "text-danger" : "text-foreground"
                  )}
                >
                  {row.avgGapMinutes != null ? gapLabel(row.avgGapMinutes) : "—"}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid w-full min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(280px,0.9fr)_minmax(0,1.1fr)]">
        <Card className="min-w-0 flex flex-col gap-4">
          <CardHeader className="!mb-0">
            <CardTitle>Filters</CardTitle>
          </CardHeader>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              className="pl-10"
              placeholder="Search main order, client, or category"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {loading ? (
            <LoadingState message="Loading orders…" />
          ) : filteredMainOrders.length === 0 ? (
            <EmptyState message="No main orders registered yet." />
          ) : (
            <div className="space-y-4 min-h-0">
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <Layers className="w-3.5 h-3.5" />
                  Main orders
                </div>
                <div className="max-h-[220px] overflow-y-auto space-y-2 pr-1">
                  {filteredMainOrders.map((order) => {
                    const isSelected = selectedMainOrderId === order.id;
                    return (
                      <div key={order.id} className="space-y-2">
                        <FilterButton
                          active={isSelected && !selectedOrderId}
                          onClick={() => selectMainOrder(order.id)}
                          title={order.mainFolderName}
                          subtitle={`${order.clientName ?? "No client"} · ${order.categoryCount} categories`}
                        />
                        {isSelected && (
                          <div className="flex items-center gap-1 text-[10px] text-muted-foreground pl-1">
                            <StatusBadge status={order.status} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {selectedMainOrder && (
                <div className="space-y-2 border-t border-border/50 pt-4">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <ChevronRight className="w-3.5 h-3.5" />
                    Category orders
                  </div>
                  <p className="text-[11px] text-muted-foreground -mt-1 truncate" title={selectedMainOrder.mainFolderName}>
                    {selectedMainOrder.mainFolderName}
                  </p>
                  {reportLoading && !report ? (
                    <LoadingState message="Loading categories…" />
                  ) : categoryOptions.length === 0 ? (
                    <EmptyState message="No category orders in this main order." />
                  ) : (
                    <div className="max-h-[260px] overflow-y-auto space-y-2 pr-1">
                      <FilterButton
                        active={!selectedOrderId}
                        onClick={() => setSelectedOrderId(null)}
                        title="All category orders"
                        subtitle={`${categoryOptions.length} orders · main order summary`}
                        indent
                      />
                      {categoryOptions.map((category) => {
                        const label = category.orderCategoryName ?? category.folderName;
                        return (
                          <FilterButton
                            key={category.id}
                            active={selectedOrderId === category.id}
                            onClick={() => {
                              setSelectedMainOrderId(selectedMainOrder.id);
                              setSelectedOrderId(category.id);
                            }}
                            title={label}
                            subtitle={category.imageCategory ?? category.folderName}
                            indent
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>

        <Card className="min-w-0">
          {!selectedMainOrderId ? (
            <EmptyState message="Select a main order to view production and QC timing variance." />
          ) : reportLoading && !report ? (
            <LoadingState message="Calculating timings…" />
          ) : !report || !displaySummary ? (
            <EmptyState message="Report unavailable for this selection." />
          ) : (
            <div className="space-y-5">
              <CardHeader className="!mb-0">
                <CardTitle>{displayTitle}</CardTitle>
                <p className="text-xs text-muted-foreground mt-1">
                  {selectedOrderId ? (
                    <>
                      Category order · {visibleCategories[0]?.imageCategory ?? "—"}
                      {visibleCategories[0]?.files.length != null && ` · ${visibleCategories[0].files.length} files`}
                    </>
                  ) : (
                    <>
                      {report.clientName ?? "No client"} · {report.totalImageCount} images
                      {report.readyToUploadAt
                        ? ` · Ready to upload ${new Date(report.readyToUploadAt).toLocaleString()}`
                        : " · Final QC pending Ready to Upload"}
                    </>
                  )}
                </p>
              </CardHeader>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  label="Avg edit time"
                  sub="Designer through Final QC"
                  value={
                    displaySummary.averageActualMinutes != null
                      ? formatMinutes(displaySummary.averageActualMinutes)
                      : "—"
                  }
                />
                <StatCard
                  label="Avg target"
                  value={
                    displaySummary.averageTargetMinutes != null
                      ? formatMinutes(displaySummary.averageTargetMinutes)
                      : "—"
                  }
                />
                <StatCard
                  label="Avg gap"
                  value={gapLabel(displaySummary.averageGapMinutes)}
                  accent={
                    (displaySummary.averageGapMinutes ?? 0) > 0.01
                      ? "danger"
                      : (displaySummary.averageGapMinutes ?? 0) < -0.01
                        ? "success"
                        : undefined
                  }
                />
                <StatCard
                  label="Avg production time"
                  sub="Designer stage only"
                  value={
                    displaySummary.averageProductionMinutes != null
                      ? formatMinutes(displaySummary.averageProductionMinutes)
                      : "—"
                  }
                />
              </div>

              {visibleCategories.length === 0 ? (
                <EmptyState message="No category data for this filter." />
              ) : (
                visibleCategories.map((category) => (
                  <CategoryDetail key={category.orderId} category={category} />
                ))
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
