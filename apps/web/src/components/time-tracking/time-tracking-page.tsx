"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  FileStack,
  Layers,
  Search,
  Timer,
} from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  StatusBadge,
  useRealtime,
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

interface ShiftOption {
  id: string;
  name: string;
  startHour: number;
  endHour: number;
}

interface BatchSummary {
  batchKey: string;
  assignee: string;
  batchSize: number;
  averageMinutes: number;
  targetMinutes: number | null;
  gapMinutes: number | null;
}

interface FileAttemptTimeBreakdown {
  attemptNumber: number;
  minutes: number;
  batchSize: number;
  isCorrection?: boolean;
}

interface FileTimeBreakdown {
  workflowItemId: string;
  rawFileName: string;
  status?: string;
  designerName: string | null;
  qcName: string | null;
  rawProductionMinutes?: number | null;
  rawQc1Minutes?: number | null;
  rawQc2Minutes?: number | null;
  allocatedProductionMinutes: number | null;
  allocatedQc1Minutes: number | null;
  allocatedQc2Minutes: number | null;
  totalActualMinutes: number | null;
  targetTotalMinutes: number | null;
  gapTotalMinutes: number | null;
  gapProductionMinutes: number | null;
  gapQcMinutes: number | null;
  productionBatchSize: number;
  qc1BatchSize: number;
  correctionCount: number;
  productionAttempts: FileAttemptTimeBreakdown[];
  qc1Attempts: FileAttemptTimeBreakdown[];
  reliable: boolean;
}

interface CategoryReport {
  orderId: string;
  folderName: string;
  imageCategory: string | null;
  status: string;
  assignedDesigners: string[];
  assignedQcCount: number;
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
    averageQc1Minutes: number | null;
    averageQc2Minutes: number | null;
    averageQcMinutes: number | null;
    averageQcGapMinutes: number | null;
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

interface ClientGapRollup {
  clientName: string;
  avgGapMinutes: number | null;
  avgProductionGapMinutes: number | null;
  avgQcGapMinutes: number | null;
  avgEditTimeGapMinutes: number | null;
  filesWithTiming: number;
}

type DetailTab = "order_files" | "production_timing" | "qc_timing";

const DETAIL_TABS: Array<{
  id: DetailTab;
  label: string;
  icon: typeof FileStack;
}> = [
  { id: "order_files", label: "Order files", icon: FileStack },
  { id: "production_timing", label: "Production timing", icon: Timer },
  { id: "qc_timing", label: "QC timing", icon: ClipboardCheck },
];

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

function ClientGapChart({
  title,
  subtitle,
  rows,
  getGap,
}: {
  title: string;
  subtitle: string;
  rows: ClientGapRollup[];
  getGap: (row: ClientGapRollup) => number | null;
}) {
  const chartRows = [...rows]
    .filter((row) => getGap(row) != null)
    .sort((a, b) => (getGap(b) ?? 0) - (getGap(a) ?? 0))
    .slice(0, 12);
  const maxAbsGap = Math.max(0.1, ...chartRows.map((row) => Math.abs(getGap(row) ?? 0)));

  if (chartRows.length === 0) return null;

  return (
    <Card className="h-full p-4">
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      <p className="mb-4 min-h-[2rem] text-xs text-muted-foreground">{subtitle}</p>
      <div className="space-y-2">
        {chartRows.map((row) => {
          const gap = getGap(row);
          const isSlow = (gap ?? 0) > 0.5;

          return (
            <div
              key={row.clientName}
              className="grid grid-cols-[minmax(56px,0.85fr)_minmax(0,1.45fr)_72px] items-center gap-2 text-sm"
            >
              <span className="truncate font-medium" title={row.clientName}>
                {row.clientName}
              </span>
              <div className="h-2 overflow-hidden rounded-full bg-muted/40">
                <div
                  className={cn("h-full rounded-full", isSlow ? "bg-red-500" : "bg-primary")}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(8, (Math.abs(gap ?? 0) / maxAbsGap) * 100)
                    )}%`,
                  }}
                />
              </div>
              <span
                className={cn(
                  "text-right text-xs font-medium tabular-nums",
                  isSlow ? "text-danger" : "text-foreground"
                )}
              >
                {gap != null ? gapLabel(gap) : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
function todayInputValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

function buildFilterQuery(fromDate: string, toDate: string, shiftIds: string[]) {
  const params = new URLSearchParams();
  if (fromDate) params.set("fromDate", fromDate);
  if (toDate) params.set("toDate", toDate);
  if ((fromDate || toDate) && shiftIds.length > 0) {
    params.set("shiftIds", shiftIds.join(","));
  }
  const query = params.toString();
  return query ? `&${query}` : "";
}

function qc2StageSub(summary: CategoryReport["summary"]) {
  const parts = ["Final QC -> Complete QC2"];
  if (summary.averageQcMinutes != null) {
    parts.push(`QC total ${formatMinutes(summary.averageQcMinutes)}`);
  }
  return parts.join(" - ");
}

function fileProductionMinutes(file: FileTimeBreakdown): number | null {
  return file.allocatedProductionMinutes ?? file.rawProductionMinutes ?? null;
}

function fileQc1Minutes(file: FileTimeBreakdown): number | null {
  return file.allocatedQc1Minutes ?? file.rawQc1Minutes ?? null;
}

function fileQc2Minutes(file: FileTimeBreakdown): number | null {
  return file.allocatedQc2Minutes ?? file.rawQc2Minutes ?? null;
}

function AttemptTimeCell({
  attempts,
  fallbackMinutes,
  fallbackBatchSize,
  correctionCount,
}: {
  attempts: FileAttemptTimeBreakdown[];
  fallbackMinutes: number | null;
  fallbackBatchSize: number;
  correctionCount: number;
}) {
  const displayedAttempts =
    attempts.length > 0
      ? attempts
      : fallbackMinutes != null
        ? [{ attemptNumber: 1, minutes: fallbackMinutes, batchSize: fallbackBatchSize, isCorrection: false }]
        : [];

  if (displayedAttempts.length === 0 && correctionCount === 0) return <>—</>;

  const hasCorrectionSegments =
    correctionCount > 0 || displayedAttempts.some((attempt) => attempt.isCorrection);

  return (
    <div className="space-y-0.5 whitespace-nowrap">
      {displayedAttempts.map((attempt, index) => {
        const showPlus = index > 0 || attempt.isCorrection === true;
        return (
          <div key={`${attempt.attemptNumber}-${index}`} className="tabular-nums">
            {showPlus ? "+ " : ""}
            {formatMinutes(attempt.minutes)}
            {attempt.batchSize > 1 ? ` (×${attempt.batchSize})` : ""}
          </div>
        );
      })}
      {hasCorrectionSegments ? (
        <div className="pt-0.5 text-[10px] font-semibold text-warning">
          Correction ({Math.max(correctionCount, displayedAttempts.filter((a) => a.isCorrection).length || 1)}x)
        </div>
      ) : null}
    </div>
  );
}

function fileTotalMinutes(file: FileTimeBreakdown): number | null {
  if (file.totalActualMinutes != null) return file.totalActualMinutes;
  const prod = fileProductionMinutes(file);
  const qc1 = fileQc1Minutes(file);
  const qc2 = fileQc2Minutes(file);
  if (prod == null && qc1 == null && qc2 == null) return null;
  return Math.round(((prod ?? 0) + (qc1 ?? 0) + (qc2 ?? 0)) * 100) / 100;
}

function fileGapMinutes(file: FileTimeBreakdown): number | null {
  if (file.gapTotalMinutes != null) return file.gapTotalMinutes;
  const total = fileTotalMinutes(file);
  if (total != null && file.targetTotalMinutes != null) {
    return Math.round((total - file.targetTotalMinutes) * 100) / 100;
  }
  return file.gapProductionMinutes ?? null;
}

function filesWithRecordedTiming(files: FileTimeBreakdown[]): number {
  return files.filter(
    (file) =>
      fileProductionMinutes(file) != null ||
      fileQc1Minutes(file) != null ||
      fileQc2Minutes(file) != null
  ).length;
}

type FileTimeRow = FileTimeBreakdown & { categoryLabel?: string };

function combineCategoryFiles(categories: CategoryReport[]): FileTimeRow[] {
  return categories.flatMap((category) =>
    category.files.map((file) => ({
      ...file,
      categoryLabel: category.imageCategory ?? category.folderName,
    }))
  );
}

function combineCategoryBatches(
  categories: CategoryReport[],
  pick: (category: CategoryReport) => BatchSummary[]
): BatchSummary[] {
  return categories
    .flatMap((category) => pick(category))
    .sort((a, b) => (b.gapMinutes ?? -Infinity) - (a.gapMinutes ?? -Infinity));
}

function BatchTable({ title, batches }: { title?: string; batches: BatchSummary[] }) {
  if (batches.length === 0) return null;
  return (
    <div>
      {title ? <h4 className="text-sm font-semibold text-foreground mb-2">{title}</h4> : null}
      <div className="overflow-auto max-h-[13rem] rounded-lg border border-border/60">
        <table className="table-base text-xs">
          <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_0_var(--border)]">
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

function CategorySectionHeader({ category }: { category: CategoryReport }) {
  const fileCount = category.files.length;
  const targetLine = category.target
    ? ` · Target ${formatMinutes(category.target.targetMinutesPerImage)} (prod ${formatMinutes(category.target.productionMinutesPerImage)} + QC ${formatMinutes(category.target.qcMinutesPerImage)})`
    : "";

  return (
    <div>
      <h3 className="text-sm font-semibold text-foreground">{category.folderName}</h3>
      <p className="text-xs text-muted-foreground mt-1">
        Category: {category.imageCategory ?? "—"}
        {targetLine}
        {` · ${fileCount} file${fileCount === 1 ? "" : "s"}`}
      </p>
    </div>
  );
}

function OrderMetaRow({
  status,
  designerCount,
  qcCount,
}: {
  status: string;
  designerCount: number;
  qcCount: number;
}) {
  return (
    <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        <span className="tabular-nums">Designers: {designerCount}</span>
        <span className="tabular-nums">QC: {qcCount}</span>
      </div>
      <StatusBadge status={status} />
    </div>
  );
}

function CategoryOrderMeta({ category }: { category: CategoryReport }) {
  return (
    <OrderMetaRow
      status={category.status}
      designerCount={category.assignedDesigners.length}
      qcCount={category.assignedQcCount}
    />
  );
}

function MainOrderMeta({
  status,
  categories,
}: {
  status: string;
  categories: CategoryReport[];
}) {
  const designerCount = new Set(categories.flatMap((category) => category.assignedDesigners)).size;
  const qcCount = categories.reduce((sum, category) => sum + category.assignedQcCount, 0);

  return <OrderMetaRow status={status} designerCount={designerCount} qcCount={qcCount} />;
}

function FileTimeTable({
  files,
  showCategory = false,
}: {
  files: FileTimeRow[];
  showCategory?: boolean;
}) {
  if (files.length === 0) {
    return <EmptyState message="No file timing data for this selection." />;
  }

  const timedCount = filesWithRecordedTiming(files);

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {timedCount} of {files.length} file{files.length === 1 ? "" : "s"} with recorded timing
        {timedCount < files.length
          ? " · Files still in progress show timing after Need QC submit"
          : ""}
      </p>
      <div className="overflow-auto max-h-[28rem] rounded-lg border border-border/60">
      <table className="table-base text-xs">
        <thead className="sticky top-0 bg-card z-10 shadow-[0_1px_0_0_var(--border)]">
          <tr>
            {showCategory ? <th>Category</th> : null}
            <th>File</th>
            <th>Status</th>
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
          {files.map((file) => {
            const prodMinutes = fileProductionMinutes(file);
            const qc1Minutes = fileQc1Minutes(file);
            const qc2Minutes = fileQc2Minutes(file);
            const totalMinutes = fileTotalMinutes(file);
            const gapMinutes = fileGapMinutes(file);

            return (
            <tr key={file.workflowItemId}>
              {showCategory ? (
                <td className="max-w-[120px] truncate" title={file.categoryLabel}>
                  {file.categoryLabel ?? "—"}
                </td>
              ) : null}
              <td className="font-mono max-w-[220px] truncate" title={file.rawFileName}>
                {file.rawFileName}
              </td>
              <td className="max-w-[120px] truncate">
                <StatusBadge status={file.status ?? "not_started"} />
              </td>
              <td className="max-w-[140px] truncate">{file.designerName ?? "—"}</td>
              <td className="tabular-nums">
                <AttemptTimeCell
                  attempts={file.productionAttempts ?? []}
                  fallbackMinutes={prodMinutes}
                  fallbackBatchSize={file.productionBatchSize}
                  correctionCount={file.correctionCount ?? 0}
                />
              </td>
              <td className="tabular-nums">
                <AttemptTimeCell
                  attempts={file.qc1Attempts ?? []}
                  fallbackMinutes={qc1Minutes}
                  fallbackBatchSize={file.qc1BatchSize}
                  correctionCount={file.correctionCount ?? 0}
                />
              </td>
              <td className="tabular-nums">
                {qc2Minutes != null ? formatMinutes(qc2Minutes) : "—"}
              </td>
              <td className="tabular-nums font-medium">
                {totalMinutes != null ? formatMinutes(totalMinutes) : "—"}
              </td>
              <td className="tabular-nums">
                {file.targetTotalMinutes != null ? formatMinutes(file.targetTotalMinutes) : "—"}
              </td>
              <td
                className={cn(
                  "tabular-nums font-medium",
                  (gapMinutes ?? 0) > 0.01
                    ? "text-danger"
                    : (gapMinutes ?? 0) < -0.01
                      ? "text-success"
                      : ""
                )}
              >
                {gapLabel(gapMinutes)}
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function DetailTabBar({
  activeTab,
  onTabChange,
}: {
  activeTab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 border-b border-border/50 pb-3">
      {DETAIL_TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onTabChange(id)}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
            activeTab === id
              ? "bg-primary-muted text-primary border-primary/30"
              : "border-border/60 text-muted-foreground hover:text-foreground hover:bg-card"
          )}
        >
          <Icon className="w-4 h-4 shrink-0" />
          {label}
        </button>
      ))}
    </div>
  );
}

function CombinedCategoryDetail({
  categories,
  detailTab,
}: {
  categories: CategoryReport[];
  detailTab: DetailTab;
}) {
  const fileCount = categories.reduce((sum, category) => sum + category.files.length, 0);
  const productionBatches = combineCategoryBatches(categories, (category) => category.productionBatches);
  const qcBatches = combineCategoryBatches(categories, (category) => category.qc1Batches);

  return (
    <div className="space-y-4 border-t border-border/50 pt-4">
      <p className="text-xs text-muted-foreground">
        Combined across {categories.length} category orders · {fileCount} files
      </p>

      {detailTab === "order_files" ? (
        <FileTimeTable files={combineCategoryFiles(categories)} showCategory />
      ) : null}

      {detailTab === "production_timing" ? (
        productionBatches.length === 0 ? (
          <EmptyState message="No production batch timing for this main order." />
        ) : (
          <BatchTable batches={productionBatches} />
        )
      ) : null}

      {detailTab === "qc_timing" ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            QC1 = QC In Progress to QC Completed · QC2 = Final Done to Complete QC2
          </p>
          {qcBatches.length === 0 ? (
            <EmptyState message="No QC1 batch timing for this main order." />
          ) : (
            <BatchTable batches={qcBatches} />
          )}
        </div>
      ) : null}
    </div>
  );
}

function CategoryOrderFilesPanel({ category }: { category: CategoryReport }) {
  return (
    <div className="space-y-4 border-t border-border/50 pt-4">
      <CategorySectionHeader category={category} />
      <FileTimeTable files={category.files} />
    </div>
  );
}

function CategoryProductionTimingPanel({ category }: { category: CategoryReport }) {
  const productionTarget = category.target?.productionMinutesPerImage ?? null;

  return (
    <div className="space-y-4 border-t border-border/50 pt-4">
      <CategorySectionHeader category={category} />
      {productionTarget != null ? (
        <p className="text-xs text-muted-foreground">
          Production target: {formatMinutes(productionTarget)} per file
        </p>
      ) : null}
      {category.productionBatches.length === 0 ? (
        <EmptyState message="No production batch timing for this category." />
      ) : (
        <BatchTable batches={category.productionBatches} />
      )}
    </div>
  );
}

function CategoryQcTimingPanel({ category }: { category: CategoryReport }) {
  const qcTarget = category.target?.qcMinutesPerImage ?? null;

  return (
    <div className="space-y-4 border-t border-border/50 pt-4">
      <CategorySectionHeader category={category} />
      <p className="text-xs text-muted-foreground">
        QC1 = QC In Progress → QC Completed
        {qcTarget != null ? ` · target ${formatMinutes(qcTarget)}/file` : ""}
        {" · "}
        QC2 = Final Done to Complete QC2
        {category.qc2MinutesPerFile != null
          ? ` · avg ${formatMinutes(category.qc2MinutesPerFile)}/file`
          : " · awaiting Complete QC2"}
      </p>
      <p className="text-xs text-muted-foreground">
        Client QC comparison uses QC1 + QC2
        {category.summary.averageQcMinutes != null
          ? `: ${formatMinutes(category.summary.averageQcMinutes)}/file`
          : ""}
        {category.summary.averageQcGapMinutes != null
          ? ` - gap ${gapLabel(category.summary.averageQcGapMinutes)}`
          : ""}
      </p>
      {category.qc1Batches.length === 0 ? (
        <EmptyState message="No QC1 batch timing for this category yet." />
      ) : (
        <BatchTable batches={category.qc1Batches} />
      )}
    </div>
  );
}

function CategoryDetail({
  category,
  detailTab,
}: {
  category: CategoryReport;
  detailTab: DetailTab;
}) {
  if (detailTab === "production_timing") {
    return <CategoryProductionTimingPanel category={category} />;
  }
  if (detailTab === "qc_timing") {
    return <CategoryQcTimingPanel category={category} />;
  }
  return <CategoryOrderFilesPanel category={category} />;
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

export function TimeTrackingPage({ showClientRollup = false }: { showClientRollup?: boolean }) {
  const [mainOrders, setMainOrders] = useState<MainOrderOption[]>([]);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [clientRollup, setClientRollup] = useState<ClientGapRollup[]>([]);
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);
  const [selectedMainOrderId, setSelectedMainOrderId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("order_files");
  const [report, setReport] = useState<MainOrderReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const mainOrdersRequestRef = useRef<AbortController | null>(null);
  const reportRequestRef = useRef<AbortController | null>(null);

  const filterQuery = useMemo(
    () => buildFilterQuery(fromDate, toDate, selectedShiftIds),
    [fromDate, selectedShiftIds, toDate]
  );

  const loadMainOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    mainOrdersRequestRef.current?.abort();
    const controller = new AbortController();
    mainOrdersRequestRef.current = controller;
    try {
      const requests = [
        fetch(`/api/analytics/time-tracking?list=mainOrders${filterQuery}`, {
          cache: "no-store",
          signal: controller.signal,
        }),
      ];
      if (showClientRollup) {
        requests.push(
          fetch("/api/analytics/time-tracking?rollup=clients", {
            cache: "no-store",
            signal: controller.signal,
          })
        );
      }
      const [ordersRes, rollupRes] = await Promise.all(requests);
      if (!ordersRes.ok) return;
      const data = await ordersRes.json();
      if (controller.signal.aborted) return;
      setMainOrders(data.mainOrders ?? []);
      setShifts(data.shifts ?? []);
      if (rollupRes?.ok) {
        const rollupData = await rollupRes.json();
        if (!controller.signal.aborted) setClientRollup(rollupData.clients ?? []);
      }
    } catch {
      /* Keep the last good list during transient background refresh failures. */
    } finally {
      if (mainOrdersRequestRef.current === controller) {
        mainOrdersRequestRef.current = null;
        setLoading(false);
      }
    }
  }, [filterQuery, showClientRollup]);

  const loadReport = useCallback(async (mainOrderId: string, silent = false) => {
    if (!silent) setReportLoading(true);
    reportRequestRef.current?.abort();
    const controller = new AbortController();
    reportRequestRef.current = controller;
    try {
      const res = await fetch(
        `/api/analytics/time-tracking?mainOrderId=${encodeURIComponent(mainOrderId)}${filterQuery}`,
        { cache: "no-store", signal: controller.signal }
      );
      const data = await res.json();
      if (res.ok && !controller.signal.aborted) setReport(data.report ?? null);
    } catch {
      /* Keep the last good report during transient background refresh failures. */
    } finally {
      if (reportRequestRef.current === controller) {
        reportRequestRef.current = null;
        setReportLoading(false);
      }
    }
  }, [filterQuery]);

  useEffect(() => {
    return () => {
      mainOrdersRequestRef.current?.abort();
      reportRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    void loadMainOrders();
  }, [loadMainOrders]);

  useEffect(() => {
    if (selectedMainOrderId) void loadReport(selectedMainOrderId);
    else setReport(null);
  }, [selectedMainOrderId, loadReport]);

  useEffect(() => {
    if (!selectedMainOrderId) return;
    const intervalId = window.setInterval(() => {
      void loadReport(selectedMainOrderId, true);
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, [loadReport, selectedMainOrderId]);

  const refreshLive = useCallback(async () => {
    await loadMainOrders(true);
    if (selectedMainOrderId) await loadReport(selectedMainOrderId, true);
  }, [loadMainOrders, loadReport, selectedMainOrderId]);

  useRealtime(refreshLive);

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
    setDetailTab("order_files");
  }

  function selectCategoryOrder(mainOrderId: string, categoryOrderId: string) {
    setSelectedMainOrderId(mainOrderId);
    setSelectedOrderId(categoryOrderId);
    setDetailTab("order_files");
  }

  function toggleShift(shiftId: string) {
    if (!fromDate && !toDate) {
      const today = todayInputValue();
      setFromDate(today);
      setToDate(today);
    }
    setSelectedShiftIds((current) => {
      return current.includes(shiftId)
        ? current.filter((id) => id !== shiftId)
        : [...current, shiftId];
    });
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
      >
        <div className="flex max-w-full flex-wrap items-end justify-end gap-2">
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="time-from-date" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                From
              </label>
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  id="time-from-date"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 rounded-lg border border-border bg-card pl-8 pr-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label htmlFor="time-to-date" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                To
              </label>
              <input
                id="time-to-date"
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 rounded-lg border border-border bg-card px-2 text-xs"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 text-[11px] font-medium text-muted-foreground">Shift</div>
            <div className="flex flex-wrap justify-end gap-1">
              <button
                type="button"
                onClick={() => setSelectedShiftIds([])}
                className={cn(
                  "h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                  selectedShiftIds.length === 0
                    ? "border-primary/40 bg-primary-muted text-primary"
                    : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                All
              </button>
              {shifts.map((shift) => (
                <button
                  key={shift.id}
                  type="button"
                  onClick={() => toggleShift(shift.id)}
                  className={cn(
                    "h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                    selectedShiftIds.includes(shift.id)
                      ? "border-primary/40 bg-primary-muted text-primary"
                      : "border-border/60 bg-card text-muted-foreground hover:text-foreground"
                  )}
                  aria-pressed={selectedShiftIds.includes(shift.id)}
                >
                  {shift.name}
                </button>
              ))}
            </div>
          </div>

          <Button type="button" variant="secondary" size="sm" className="h-9" disabled>
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Export report
          </Button>
        </div>
      </PageHeader>

      {showClientRollup && !filterQuery && clientRollup.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <ClientGapChart
            title="Avg production gap by client"
            subtitle="Clients ranked by average production gap vs production target."
            rows={clientRollup}
            getGap={(row) => row.avgProductionGapMinutes ?? row.avgGapMinutes}
          />
          <ClientGapChart
            title="Avg QC gap by client"
            subtitle="Clients ranked by average QC1 + QC2 gap vs client QC target."
            rows={clientRollup}
            getGap={(row) => row.avgQcGapMinutes}
          />
          <ClientGapChart
            title="Avg edit time gap by client"
            subtitle="Clients ranked by average production + QC gap vs total target."
            rows={clientRollup}
            getGap={(row) => row.avgEditTimeGapMinutes}
          />
        </div>
      ) : null}
      <div className="grid w-full min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(220px,0.48fr)_minmax(0,1.52fr)]">
        <Card className="min-w-0 flex flex-col gap-3 p-4">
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
                <div className="max-h-[200px] overflow-y-auto space-y-2 pr-1">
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
                    <div className="max-h-[240px] overflow-y-auto space-y-2 pr-1">
                      <FilterButton
                        active={!selectedOrderId}
                        onClick={() => {
                          setSelectedOrderId(null);
                          setDetailTab("order_files");
                        }}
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
                            onClick={() => selectCategoryOrder(selectedMainOrder.id, category.id)}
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

        <Card className="min-w-0 p-4 sm:p-5">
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
                {selectedOrderId && visibleCategories[0] ? (
                  <CategoryOrderMeta category={visibleCategories[0]} />
                ) : selectedMainOrder ? (
                  <MainOrderMeta status={selectedMainOrder.status} categories={report.categories} />
                ) : null}
              </CardHeader>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
                <StatCard
                  label="Avg production time"
                  sub="Designer -> Need QC"
                  value={
                    displaySummary.averageProductionMinutes != null
                      ? formatMinutes(displaySummary.averageProductionMinutes)
                      : "-"
                  }
                />
                <StatCard
                  label="Avg QC1 time"
                  sub="QC In Progress -> QC Completed"
                  value={
                    displaySummary.averageQc1Minutes != null
                      ? formatMinutes(displaySummary.averageQc1Minutes)
                      : "-"
                  }
                />
                <StatCard
                  label="Avg QC2 time"
                  sub={qc2StageSub(displaySummary)}
                  value={
                    displaySummary.averageQc2Minutes != null
                      ? formatMinutes(displaySummary.averageQc2Minutes)
                      : "-"
                  }
                />
                <StatCard
                  label="Avg edit time"
                  sub="Prod + QC1 + QC2 (when Complete)"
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
              </div>

              <DetailTabBar activeTab={detailTab} onTabChange={setDetailTab} />

              {visibleCategories.length === 0 ? (
                <EmptyState message="No category data for this filter." />
              ) : selectedOrderId ? (
                visibleCategories.map((category) => (
                  <CategoryDetail key={category.orderId} category={category} detailTab={detailTab} />
                ))
              ) : (
                <CombinedCategoryDetail categories={visibleCategories} detailTab={detailTab} />
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
