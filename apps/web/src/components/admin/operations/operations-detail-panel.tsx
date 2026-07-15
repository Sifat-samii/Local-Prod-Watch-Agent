"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingState } from "@/components/ui";
import {
  OrderDetailContent,
  OrderDetailHeader,
  OrderDetailTabBar,
  type OrderDetailResponse,
  type OrderDetailTab,
  type OrderSummaryRow,
} from "./order-detail-views";

type Mode = "workflow" | "orders" | "issues";
type Row = Record<string, unknown> & { id: string };

const LABELS: Record<string, string> = {
  fileName: "File",
  clientName: "Client",
  mainOrderName: "Main order",
  orderName: "Order",
  designerName: "Designer",
  qcName: "QC",
};

function display(value: unknown, key: string) {
  if (value == null || value === "") return "—";
  if (key.endsWith("At") && typeof value === "string") return new Date(value).toLocaleString();
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function RecordView({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    return value.length === 0 ? (
      <EmptyState message="No history for this section." />
    ) : (
      <div className="space-y-2">
        {value.slice(0, 100).map((entry, index) => (
          <div
            key={isRecord(entry) && typeof entry.id === "string" ? entry.id : index}
            className="rounded-lg border bg-card p-3"
          >
            {isRecord(entry) ? (
              <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                {Object.entries(entry)
                  .filter(([, field]) =>
                    field == null || ["string", "number", "boolean"].includes(typeof field)
                  )
                  .map(([key, field]) => (
                    <div key={key} className="min-w-0">
                      <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        {LABELS[key] ?? key.replace(/([A-Z])/g, " $1")}
                      </dt>
                      <dd className="truncate text-sm" title={display(field, key)}>
                        {display(field, key)}
                      </dd>
                    </div>
                  ))}
              </dl>
            ) : (
              <p className="text-sm">{display(entry, "value")}</p>
            )}
          </div>
        ))}
      </div>
    );
  }
  if (isRecord(value)) {
    return (
      <div className="space-y-5">
        {Object.entries(value).map(([key, entry]) => (
          <section key={key}>
            <h3 className="mb-2 text-sm font-semibold capitalize">
              {key.replace(/([A-Z])/g, " $1")}
            </h3>
            {isRecord(entry) ? (
              <dl className="grid gap-2 rounded-lg border bg-card p-3 sm:grid-cols-2">
                {Object.entries(entry).map(([fieldKey, field]) => (
                  <div key={fieldKey} className="min-w-0">
                    <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      {fieldKey.replace(/([A-Z])/g, " $1")}
                    </dt>
                    <dd className="break-words text-sm">
                      {isRecord(field) || Array.isArray(field)
                        ? display(Array.isArray(field) ? field : Object.values(field), fieldKey)
                        : display(field, fieldKey)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <RecordView value={entry} />
            )}
          </section>
        ))}
      </div>
    );
  }
  return <p className="text-sm">{display(value, "value")}</p>;
}

function toOrderSummaryRow(
  row: Row,
  extras?: { registeredShift?: string | null }
): OrderSummaryRow {
  return {
    id: row.id,
    mainOrderName: typeof row.mainOrderName === "string" ? row.mainOrderName : undefined,
    clientName: typeof row.clientName === "string" ? row.clientName : null,
    status: typeof row.status === "string" ? row.status : undefined,
    categoryCount: typeof row.categoryCount === "number" ? row.categoryCount : undefined,
    totalImages: typeof row.totalImages === "number" ? row.totalImages : undefined,
    progress: typeof row.progress === "number" ? row.progress : undefined,
    qcCompleted: typeof row.qcCompleted === "number" ? row.qcCompleted : undefined,
    qc2Completed: typeof row.qc2Completed === "number" ? row.qc2Completed : undefined,
    activeIssueCount: typeof row.activeIssueCount === "number" ? row.activeIssueCount : undefined,
    isPriority: typeof row.isPriority === "boolean" ? row.isPriority : undefined,
    designers: Array.isArray(row.designers) ? row.designers.map(String) : undefined,
    qcs: Array.isArray(row.qcs) ? row.qcs.map(String) : undefined,
    categories: Array.isArray(row.categories) ? row.categories.map(String) : undefined,
    registeredAt: typeof row.registeredAt === "string" ? row.registeredAt : undefined,
    registeredShift: extras?.registeredShift ?? undefined,
    lastActivityAt: typeof row.lastActivityAt === "string" ? row.lastActivityAt : undefined,
    deliveryState: typeof row.deliveryState === "string" ? row.deliveryState : undefined,
  };
}

export function OperationsDetailPanel({
  mode,
  row,
  onClose,
}: {
  mode: Mode;
  row: Row;
  onClose: () => void;
}) {
  const workflowTabs = ["trace"] as const;
  const [tab, setTab] = useState<OrderDetailTab | "trace">(
    mode === "orders" ? "overview" : workflowTabs[0]
  );
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    const path =
      mode === "workflow"
        ? `/api/admin/operations/workflow/${row.id}`
        : `/api/admin/operations/orders/${row.id}?tab=${tab}`;
    fetch(path, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Detail load failed");
        setData(body);
      })
      .catch((loadError) => {
        if (loadError.name !== "AbortError") setError(loadError.message);
      });
    return () => controller.abort();
  }, [mode, row.id, tab]);

  const title =
    mode === "orders"
      ? display(row.mainOrderName, "title")
      : display(row.fileName ?? row.mainOrderName ?? row.issueType, "title");

  const orderPayload =
    mode === "orders" && data && typeof data === "object"
      ? (data as OrderDetailResponse)
      : null;
  const summaryRow = toOrderSummaryRow(row, {
    registeredShift:
      orderPayload?.registrationShift?.name ??
      orderPayload?.orders?.map((order) => order.shift?.name ?? null).find((name) => !!name) ??
      null,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${mode} details`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[min(92vh,880px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border/70 bg-background shadow-2xl">
        <div className="shrink-0 border-b border-border/70 bg-card/50 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {mode === "orders" ? (
                <OrderDetailHeader row={summaryRow} />
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-foreground">{title}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Loaded on demand · {row.id}</p>
                </>
              )}
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={onClose}
              aria-label="Close details"
              className="shrink-0"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {mode === "orders" ? (
            <div className="mt-4">
              <OrderDetailTabBar
                tab={tab as OrderDetailTab}
                onTabChange={(nextTab) => setTab(nextTab)}
              />
            </div>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {error ? (
            <ErrorState message={error} />
          ) : data == null ? (
            <LoadingState message="Loading detail…" />
          ) : mode === "orders" ? (
            <OrderDetailContent
              tab={tab as OrderDetailTab}
              row={summaryRow}
              payload={data as OrderDetailResponse}
            />
          ) : (
            <RecordView value={data} />
          )}
        </div>
      </div>
    </div>
  );
}
