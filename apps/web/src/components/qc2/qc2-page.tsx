"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, PackageCheck } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  PathWithCopy,
  ProgressBar,
  StatusBadge,
  useRealtime,
} from "@/components/ui";
import { clientFetchJson } from "@/lib/client-fetch";
import { Qc2CategoryCard, type Qc2CategorySummary } from "./qc2-category-card";

interface Qc2MainSummary {
  id: string;
  mainFolderName: string;
  mainFolderPath: string;
  clientName: string | null;
  status: string;
  finalDoneRootPath: string | null;
  qcProgress: number;
  allFinalQcComplete: boolean;
  allFinalQcCompleted: boolean;
  readyToUpload: boolean;
  categories: Qc2CategorySummary[];
}

function mainStatusKey(main: Qc2MainSummary): string {
  if (main.readyToUpload) return "ready_to_upload";
  if (main.allFinalQcCompleted) return "qc_completed_final_qc_completed";
  if (main.allFinalQcComplete) return "qc_completed_final_qc";
  return main.status;
}

function MainOrderPanel({
  main,
  onChanged,
}: {
  main: Qc2MainSummary;
  onChanged: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [markingReady, setMarkingReady] = useState(false);
  const [actionError, setActionError] = useState("");
  const pendingTotal = main.categories.reduce((sum, c) => sum + c.pendingArrangeCount, 0);
  const pendingQc2Total = main.categories.filter(
    (c) => c.finalQcArrangedAt && !c.finalQcCompletedAt && c.status !== "final_qc_completed"
  ).length;
  const canUpload = main.allFinalQcCompleted && !main.readyToUpload && main.status !== "ready_to_upload";

  async function markReadyToUpload() {
    if (!canUpload || markingReady) return;
    setMarkingReady(true);
    setActionError("");
    const result = await clientFetchJson(`/api/main-orders/${main.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ready_to_upload" }),
    });
    setMarkingReady(false);
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    onChanged();
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-background/30">
      <div className="border-b border-border/50 bg-card/40 px-4 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              className="flex items-center gap-2 text-left"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              <span className="font-semibold text-foreground">{main.mainFolderName}</span>
            </button>
            <PathWithCopy path={main.mainFolderPath} className="ml-6 mt-1" />
            {main.clientName && (
              <div className="ml-6 mt-1 text-xs text-muted">Client: {main.clientName}</div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={mainStatusKey(main)} />
            {pendingTotal > 0 && (
              <span className="text-xs font-medium text-amber-600">{pendingTotal} pending arrange</span>
            )}
            {pendingQc2Total > 0 && (
              <span className="text-xs font-medium text-indigo-600">{pendingQc2Total} pending QC2 complete</span>
            )}
            {canUpload && (
              <Button size="sm" disabled={markingReady} onClick={() => void markReadyToUpload()}>
                {markingReady ? "Marking…" : "Ready to Upload"}
              </Button>
            )}
          </div>
        </div>
        {actionError && (
          <p className="ml-6 mt-2 text-xs text-danger" role="alert">
            {actionError}
          </p>
        )}
        <div className="ml-6 mt-3 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Main order progress</span>
            <span>{main.qcProgress}%</span>
          </div>
          <ProgressBar value={main.qcProgress} />
          <div className="text-xs text-muted-foreground">
            {main.categories.length} category order{main.categories.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      {expanded && (
        <div className="space-y-2 p-3">
          {main.categories.map((category) => (
            <Qc2CategoryCard key={category.id} category={category} onChanged={onChanged} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Qc2Page() {
  const [mainOrders, setMainOrders] = useState<Qc2MainSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const fetchOrders = useCallback(async () => {
    const result = await clientFetchJson<{ mainOrders?: Qc2MainSummary[] }>("/api/qc2/orders");
    if (result.ok) {
      setMainOrders(result.data.mainOrders ?? []);
      setError("");
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  useRealtime(fetchOrders);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return mainOrders;
    return mainOrders.filter(
      (main) =>
        main.mainFolderName.toLowerCase().includes(term) ||
        (main.clientName ?? "").toLowerCase().includes(term) ||
        main.categories.some((c) => (c.orderCategoryName ?? c.folderName).toLowerCase().includes(term))
    );
  }, [mainOrders, search]);

  const pendingArrangeTotal = useMemo(
    () =>
      mainOrders.reduce(
        (sum, main) => sum + main.categories.reduce((s, c) => s + (c.canArrange ? c.pendingArrangeCount : 0), 0),
        0
      ),
    [mainOrders]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="QC2 Final Delivery"
        description="Arrange QC-Completed files into _Final Done, complete QC2 for each category, then mark Ready to Upload."
        badge={
          <span className="inline-flex items-center gap-1.5">
            <PackageCheck className="h-5 w-5 text-primary" />
            {pendingArrangeTotal > 0 && (
              <span className="inline-flex items-center rounded-full border border-amber-200/70 bg-amber-50/90 px-2 py-0.5 text-xs font-medium text-amber-700">
                {pendingArrangeTotal} awaiting arrange
              </span>
            )}
          </span>
        }
      />

      <Card className="w-full">
        <div className="mb-4 max-w-sm">
          <Input
            placeholder="Search main order, client, or category…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <LoadingState message="Loading QC2 orders…" />
        ) : error ? (
          <ErrorState message={error} />
        ) : filtered.length === 0 ? (
          <EmptyState
            message={
              mainOrders.length === 0
                ? "No orders have reached QC Completed yet. Once a category is 100% QC Completed it will appear here for Final Delivery."
                : "No orders match your search."
            }
          />
        ) : (
          <div className="space-y-4">
            {filtered.map((main) => (
              <MainOrderPanel key={main.id} main={main} onChanged={() => void fetchOrders()} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
