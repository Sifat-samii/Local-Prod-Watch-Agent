"use client";

import {
  AlertTriangle,
  Calendar,
  Clock,
  FolderOpen,
  Image,
  Package,
  Users,
} from "lucide-react";
import { EmptyState, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/utils";

export type CategoryOrder = {
  id: string;
  folderName: string;
  clientName: string | null;
  orderCategoryName: string | null;
  imageCategory: string | null;
  status: string;
  totalImageCount: number;
  isPriority: boolean;
  registeredAt: string | Date;
  shiftId?: string | null;
  shift?: { id: string; name: string } | null;
  assignedDesigners: { designerName: string }[];
  assignedQcs: { qcName: string }[];
  _count: { workflowItems: number };
};

export type OrderDetailResponse = {
  id: string;
  tab: string;
  orders: CategoryOrder[];
  registrationShift?: { id: string | null; name: string | null } | null;
  data: unknown;
};

export type OrderSummaryRow = {
  id: string;
  mainOrderName?: string;
  clientName?: string | null;
  status?: string;
  categoryCount?: number;
  totalImages?: number;
  progress?: number;
  qcCompleted?: number;
  qc2Completed?: number;
  activeIssueCount?: number;
  isPriority?: boolean;
  designers?: string[];
  qcs?: string[];
  categories?: string[];
  registeredAt?: string;
  registeredShift?: string | null;
  lastActivityAt?: string;
  deliveryState?: string;
};

const ORDER_TABS = [
  { id: "overview", label: "Overview" },
  { id: "categories", label: "Categories" },
  { id: "files", label: "Files" },
  { id: "team", label: "Team" },
  { id: "issues", label: "Issues" },
  { id: "delivery", label: "Delivery" },
  { id: "timeline", label: "Timeline" },
  { id: "audit", label: "Audit" },
  { id: "attempts", label: "QC Attempts" },
  { id: "corrections", label: "Corrections" },
] as const;

export type OrderDetailTab = (typeof ORDER_TABS)[number]["id"];

export function getOrderDetailTabs() {
  return ORDER_TABS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function formatDateTime(value: unknown): string {
  if (value == null || value === "") return "—";
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

function formatText(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
  return String(value);
}

function categoryLabel(order: CategoryOrder): string {
  return order.orderCategoryName ?? order.imageCategory ?? order.folderName;
}

function categoryRegisteredShift(order: CategoryOrder): string | null {
  return order.shift?.name ?? null;
}

function DetailField({
  label,
  value,
  mono = false,
  className,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "mt-0.5 text-sm text-foreground",
          mono && "font-mono text-xs break-all"
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card/80 p-3.5 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        {Icon ? <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground/80" /> : null}
      </div>
      <p className="mt-1.5 text-xl font-semibold tabular-nums text-foreground">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function SectionHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {description ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}

function CategoryCard({
  order,
  detailed = false,
}: {
  order: CategoryOrder;
  detailed?: boolean;
}) {
  const designers = order.assignedDesigners.map((row) => row.designerName).filter(Boolean);
  const qcs = order.assignedQcs.map((row) => row.qcName).filter(Boolean);

  return (
    <article className="rounded-xl border border-border/70 bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="truncate text-sm font-semibold text-foreground">
              {categoryLabel(order)}
            </h4>
            {order.isPriority ? (
              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                Priority
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground" title={order.folderName}>
            {order.folderName}
          </p>
        </div>
        <StatusBadge status={order.status} size="sm" />
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        <DetailField label="Client" value={formatText(order.clientName)} />
        <DetailField label="Images" value={order.totalImageCount} />
        <DetailField label="Workflow items" value={order._count.workflowItems} />
        <DetailField label="Registered" value={formatDateTime(order.registeredAt)} />
        <DetailField
          label="Registered shift"
          value={formatText(categoryRegisteredShift(order))}
        />
        {detailed ? (
          <>
            <DetailField label="Designers" value={formatText(designers)} className="sm:col-span-2" />
            <DetailField label="QC" value={formatText(qcs)} className="sm:col-span-2" />
            <DetailField label="Category ID" value={order.id} mono className="sm:col-span-2" />
          </>
        ) : null}
      </dl>
    </article>
  );
}

function DataTable({
  columns,
  rows,
  emptyMessage,
}: {
  columns: { key: string; label: string; render?: (row: Record<string, unknown>) => React.ReactNode }[];
  rows: Record<string, unknown>[];
  emptyMessage: string;
}) {
  if (rows.length === 0) return <EmptyState message={emptyMessage} />;

  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-card">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b bg-muted/30 text-left">
              {columns.map((column) => (
                <th
                  key={column.key}
                  className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={typeof row.id === "string" ? row.id : index}
                className="border-b border-border/50 last:border-0 hover:bg-muted/20"
              >
                {columns.map((column) => (
                  <td key={column.key} className="px-3 py-2.5 align-top text-foreground">
                    {column.render
                      ? column.render(row)
                      : formatText(row[column.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TimelineList({
  rows,
  emptyMessage,
  timeKey,
  titleKey,
  subtitleKeys,
}: {
  rows: Record<string, unknown>[];
  emptyMessage: string;
  timeKey: string;
  titleKey: string;
  subtitleKeys: string[];
}) {
  if (rows.length === 0) return <EmptyState message={emptyMessage} />;

  return (
    <ol className="space-y-3">
      {rows.map((row, index) => (
        <li
          key={typeof row.id === "string" ? row.id : index}
          className="relative rounded-xl border border-border/70 bg-card p-4 pl-5 shadow-sm"
        >
          <span className="absolute left-2 top-5 h-2 w-2 rounded-full bg-primary" aria-hidden />
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-sm font-medium text-foreground">
              {formatText(row[titleKey])}
            </p>
            <time className="text-xs text-muted-foreground">
              {formatDateTime(row[timeKey])}
            </time>
          </div>
          <dl className="mt-2 grid gap-2 sm:grid-cols-2">
            {subtitleKeys.map((key) => (
              <DetailField
                key={key}
                label={key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}
                value={formatText(row[key])}
              />
            ))}
          </dl>
        </li>
      ))}
    </ol>
  );
}

function OverviewTab({
  row,
  orders,
  registrationShift,
}: {
  row: OrderSummaryRow;
  orders: CategoryOrder[];
  registrationShift?: { id: string | null; name: string | null } | null;
}) {
  const registeredShiftName =
    registrationShift?.name ??
    row.registeredShift ??
    orders.map(categoryRegisteredShift).find((name) => !!name) ??
    null;
  return (
    <div className="space-y-6">
      <section>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Categories"
            value={row.categoryCount ?? orders.length}
            icon={FolderOpen}
          />
          <StatCard
            label="Total images"
            value={row.totalImages ?? orders.reduce((sum, order) => sum + order.totalImageCount, 0)}
            icon={Image}
          />
          <StatCard
            label="QC progress"
            value={`${row.progress ?? 0}%`}
            hint={
              row.qcCompleted != null && row.totalImages != null
                ? `${row.qcCompleted} of ${row.totalImages} files`
                : undefined
            }
            icon={Package}
          />
          <StatCard
            label="Active issues"
            value={row.activeIssueCount ?? 0}
            icon={AlertTriangle}
          />
        </div>
      </section>

      <section className="rounded-xl border border-border/70 bg-muted/20 p-4">
        <SectionHeading title="Order summary" />
        <dl className="grid gap-4 sm:grid-cols-2">
          <DetailField label="Client" value={formatText(row.clientName)} />
          <DetailField
            label="Status"
            value={row.status ? <StatusBadge status={row.status} size="sm" /> : "—"}
          />
          <DetailField label="Delivery state" value={formatText(row.deliveryState ?? row.status)} />
          <DetailField label="Priority" value={row.isPriority ? "Yes" : "No"} />
          <DetailField label="Registered" value={formatDateTime(row.registeredAt)} />
          <DetailField label="Registered shift" value={formatText(registeredShiftName)} />
          <DetailField label="Last activity" value={formatDateTime(row.lastActivityAt)} />
          <DetailField
            label="Team"
            value={formatText([...(row.designers ?? []), ...(row.qcs ?? [])])}
            className="sm:col-span-2"
          />
        </dl>
      </section>

      <section>
        <SectionHeading
          title="Categories"
          description={`${orders.length} linked ${orders.length === 1 ? "category" : "categories"}`}
        />
        <div className="space-y-3">
          {orders.map((order) => (
            <CategoryCard key={order.id} order={order} />
          ))}
        </div>
      </section>
    </div>
  );
}

function CategoriesTab({ orders }: { orders: CategoryOrder[] }) {
  if (orders.length === 0) return <EmptyState message="No categories found for this order." />;
  return (
    <div className="space-y-3">
      {orders.map((order) => (
        <CategoryCard key={order.id} order={order} detailed />
      ))}
    </div>
  );
}

function FilesTab({ data }: { data: unknown }) {
  const rows = asArray(data);
  return (
    <DataTable
      rows={rows}
      emptyMessage="No workflow files found for this order."
      columns={[
        {
          key: "rawFileName",
          label: "File",
          render: (row) => (
            <span className="inline-flex items-center gap-1.5">
              <span>
                {formatText(row.finalQcFileName ?? row.completedFileName ?? row.rawFileName ?? row.baseName)}
              </span>
              {row.isReference === true ? <StatusBadge status="reference" size="sm" /> : null}
            </span>
          ),
        },
        {
          key: "status",
          label: "Status",
          render: (row) =>
            row.isReference === true ? (
              <StatusBadge status="reference" size="sm" />
            ) : typeof row.status === "string" ? (
              <StatusBadge status={row.status} size="sm" />
            ) : (
              "—"
            ),
        },
        { key: "designerName", label: "Designer" },
        {
          key: "qcName",
          label: "QC",
          render: (row) => (row.isReference === true ? "—" : formatText(row.qcName)),
        },
        {
          key: "hasFinalQc",
          label: "Final QC",
          render: (row) => (row.isReference === true ? "—" : row.hasFinalQc ? "Yes" : "No"),
        },
      ]}
    />
  );
}

function TeamTab({ orders }: { orders: CategoryOrder[] }) {
  if (orders.length === 0) return <EmptyState message="No team assignments found." />;

  return (
    <div className="space-y-3">
      {orders.map((order) => {
        const designers = order.assignedDesigners.map((row) => row.designerName).filter(Boolean);
        const qcs = order.assignedQcs.map((row) => row.qcName).filter(Boolean);

        return (
          <article key={order.id} className="rounded-xl border border-border/70 bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              <h4 className="text-sm font-semibold text-foreground">{categoryLabel(order)}</h4>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Designers
                </p>
                {designers.length ? (
                  <ul className="mt-2 space-y-1">
                    {designers.map((name) => (
                      <li key={name} className="rounded-md bg-muted/40 px-2.5 py-1.5 text-sm">
                        {name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">No designers assigned</p>
                )}
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  QC
                </p>
                {qcs.length ? (
                  <ul className="mt-2 space-y-1">
                    {qcs.map((name) => (
                      <li key={name} className="rounded-md bg-muted/40 px-2.5 py-1.5 text-sm">
                        {name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">No QC assigned</p>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function IssuesTab({ data }: { data: unknown }) {
  const rows = asArray(data);
  return (
    <DataTable
      rows={rows}
      emptyMessage="No issues recorded for this order."
      columns={[
        { key: "issueType", label: "Type" },
        {
          key: "severity",
          label: "Severity",
          render: (row) =>
            typeof row.severity === "string" ? (
              <StatusBadge status={row.severity} size="sm" />
            ) : (
              "—"
            ),
        },
        {
          key: "status",
          label: "Status",
          render: (row) =>
            typeof row.status === "string" ? <StatusBadge status={row.status} size="sm" /> : "—",
        },
        { key: "openedAt", label: "Opened", render: (row) => formatDateTime(row.openedAt) },
        { key: "owner", label: "Owner" },
      ]}
    />
  );
}

function DeliveryTab({ data }: { data: unknown }) {
  const rows = asArray(data);
  return (
    <DataTable
      rows={rows}
      emptyMessage="No QC2 delivery runs found."
      columns={[
        { key: "mode", label: "Mode" },
        {
          key: "status",
          label: "Status",
          render: (row) =>
            typeof row.status === "string" ? <StatusBadge status={row.status} size="sm" /> : "—",
        },
        { key: "movedCount", label: "Moved" },
        { key: "skippedCount", label: "Skipped" },
        { key: "failedCount", label: "Failed" },
        { key: "startedAt", label: "Started", render: (row) => formatDateTime(row.startedAt) },
        { key: "completedAt", label: "Completed", render: (row) => formatDateTime(row.completedAt) },
      ]}
    />
  );
}

function AuditTab({ data, variant }: { data: unknown; variant: "timeline" | "audit" }) {
  const rows = asArray(data);
  return (
    <TimelineList
      rows={rows}
      emptyMessage={variant === "timeline" ? "No timeline events found." : "No audit events found."}
      timeKey="occurredAt"
      titleKey="eventType"
      subtitleKeys={["entityType", "actorName", "result"]}
    />
  );
}

function AttemptsTab({ data }: { data: unknown }) {
  const rows = asArray(data);
  return (
    <DataTable
      rows={rows}
      emptyMessage="No QC review attempts found."
      columns={[
        { key: "stage", label: "Stage" },
        { key: "attemptNumber", label: "Attempt" },
        { key: "outcome", label: "Outcome" },
        { key: "reviewerName", label: "Reviewer" },
        { key: "resolvedAt", label: "Resolved", render: (row) => formatDateTime(row.resolvedAt) },
      ]}
    />
  );
}

function CorrectionsTab({ data }: { data: unknown }) {
  const rows = asArray(data);
  return (
    <DataTable
      rows={rows}
      emptyMessage="No correction history found."
      columns={[
        { key: "fileName", label: "File" },
        { key: "correctionNumber", label: "#" },
        { key: "designerName", label: "Designer" },
        { key: "qcName", label: "QC" },
        { key: "occurredAt", label: "Occurred", render: (row) => formatDateTime(row.occurredAt) },
      ]}
    />
  );
}

export function OrderDetailHeader({ row }: { row: OrderSummaryRow }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-foreground">
              {formatText(row.mainOrderName)}
            </h2>
            {row.isPriority ? (
              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                Priority
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatText(row.clientName)} · {row.categoryCount ?? 0}{" "}
            {(row.categoryCount ?? 0) === 1 ? "category" : "categories"}
          </p>
        </div>
        {row.status ? <StatusBadge status={row.status} size="md" /> : null}
      </div>

      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5" />
          Registered {formatDateTime(row.registeredAt)}
        </span>
        {row.registeredShift ? (
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            Registered shift {row.registeredShift}
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" />
          Last activity {formatDateTime(row.lastActivityAt)}
        </span>
      </div>
    </div>
  );
}

export function OrderDetailTabBar({
  tab,
  onTabChange,
}: {
  tab: OrderDetailTab;
  onTabChange: (tab: OrderDetailTab) => void;
}) {
  return (
    <div
      className="flex gap-1 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="tablist"
      aria-label="Order detail sections"
    >
      {ORDER_TABS.map((item) => {
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onTabChange(item.id)}
            className={cn(
              "shrink-0 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function OrderDetailContent({
  tab,
  row,
  payload,
}: {
  tab: OrderDetailTab;
  row: OrderSummaryRow;
  payload: OrderDetailResponse;
}) {
  const orders = payload.orders ?? [];

  switch (tab) {
    case "overview":
      return (
        <OverviewTab
          row={row}
          orders={orders}
          registrationShift={payload.registrationShift}
        />
      );
    case "categories":
      return <CategoriesTab orders={orders} />;
    case "files":
      return <FilesTab data={payload.data} />;
    case "team":
      return <TeamTab orders={orders} />;
    case "issues":
      return <IssuesTab data={payload.data} />;
    case "delivery":
      return <DeliveryTab data={payload.data} />;
    case "timeline":
      return <AuditTab data={payload.data} variant="timeline" />;
    case "audit":
      return <AuditTab data={payload.data} variant="audit" />;
    case "attempts":
      return <AttemptsTab data={payload.data} />;
    case "corrections":
      return <CorrectionsTab data={payload.data} />;
    default:
      return <OverviewTab row={row} orders={orders} />;
  }
}
