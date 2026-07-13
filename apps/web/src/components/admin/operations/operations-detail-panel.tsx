"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingState } from "@/components/ui";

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

export function OperationsDetailPanel({
  mode,
  row,
  onClose,
}: {
  mode: Mode;
  row: Row;
  onClose: () => void;
}) {
  const tabs =
    mode === "workflow"
      ? ["trace"]
      : [
          "overview",
          "categories",
          "files",
          "team",
          "time",
          "issues",
          "delivery",
          "timeline",
          "audit",
          "attempts",
          "corrections",
        ];
  const [tab, setTab] = useState(tabs[0]!);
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

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/30"
      role="dialog"
      aria-modal="true"
      aria-label={`${mode} details`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="h-full w-full max-w-3xl overflow-y-auto bg-background p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">
              {display(row.fileName ?? row.mainOrderName ?? row.issueType, "title")}
            </h2>
            <p className="text-xs text-muted-foreground">Loaded on demand · {row.id}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={onClose} aria-label="Close details">
            <X className="h-4 w-4" />
          </Button>
        </div>
        {mode !== "workflow" ? (
          <div className="mb-4 flex gap-1 overflow-x-auto" role="tablist">
            {tabs.map((nextTab) => (
              <button
                key={nextTab}
                role="tab"
                aria-selected={tab === nextTab}
                onClick={() => setTab(nextTab)}
                className={`rounded-md px-3 py-1.5 text-xs ${
                  tab === nextTab ? "bg-primary text-primary-foreground" : "bg-muted/40"
                }`}
              >
                {nextTab}
              </button>
            ))}
          </div>
        ) : null}
        {error ? (
          <ErrorState message={error} />
        ) : data == null ? (
          <LoadingState message="Loading detail…" />
        ) : (
          <RecordView value={data} />
        )}
      </div>
    </div>
  );
}
