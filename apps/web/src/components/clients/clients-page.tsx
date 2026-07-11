"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Plus, Search, X } from "lucide-react";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  PageHeader,
  StatusBadge,
  SuccessAlert,
  useRealtime,
} from "@/components/ui";
import { cn } from "@/lib/utils";

interface ClientSummaryRow {
  id: string;
  name: string;
  code: string | null;
  status: string;
  categoriesCount: number;
  totalOrders: number;
  activeOrders: number;
  completedOrders: number;
  lastOrderDate: string | null;
  createdAt: string;
}

interface ClientCategory {
  id: string;
  imageCategory: string;
  targetMinutesPerImage: number;
  productionMinutesPerImage: number;
  qcMinutesPerImage: number;
  linkedOrderCount: number;
  updatedAt: string;
}

interface ClientOrder {
  id: string;
  folderName: string;
  category: string | null;
  status: string;
  isPriority: boolean;
  registeredAt: string;
  designers: string[];
  qcs: string[];
}

interface ClientDetail {
  id: string;
  name: string;
  code: string | null;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  totalOrders: number;
  activeOrders: number;
  completedOrders: number;
  lastOrderDate: string | null;
  categories: ClientCategory[];
  orders: ClientOrder[];
}

interface GlobalSummary {
  totalClients: number;
  totalCategories: number;
  totalOrdersLinked: number;
  activeOrders: number;
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="border border-border/60 rounded-lg p-3 bg-background/40">
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div className="text-xl font-semibold tabular-nums text-foreground">{value}</div>
    </div>
  );
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatMinutes(value: number) {
  return `${Number.isInteger(value) ? value : value.toFixed(1)} min`;
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-lg card p-6 shadow-elevated animate-slide-up max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2 className="text-lg font-semibold text-foreground">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted hover:text-foreground hover:bg-card border border-transparent hover:border-border/60 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function TimingFields({
  production,
  qc,
  onProductionChange,
  onQcChange,
  average,
}: {
  production: string;
  qc: string;
  onProductionChange: (v: string) => void;
  onQcChange: (v: string) => void;
  average: number;
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Production time (min/image)</Label>
          <Input type="number" min={0} step={0.5} value={production} onChange={(e) => onProductionChange(e.target.value)} />
        </div>
        <div>
          <Label>QC time (min/image)</Label>
          <Input type="number" min={0} step={0.5} value={qc} onChange={(e) => onQcChange(e.target.value)} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Average total: <span className="font-medium text-foreground tabular-nums">{formatMinutes(average)}</span>{" "}
        (production + QC)
      </p>
    </div>
  );
}

export function ClientsPage({ showAnalytics = false }: { showAnalytics?: boolean }) {
  const [search, setSearch] = useState("");
  const [clients, setClients] = useState<ClientSummaryRow[]>([]);
  const [summary, setSummary] = useState<GlobalSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [editClientOpen, setEditClientOpen] = useState(false);
  const [addCategoryOpen, setAddCategoryOpen] = useState(false);
  const [editCategory, setEditCategory] = useState<ClientCategory | null>(null);

  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formContact, setFormContact] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formStatus, setFormStatus] = useState("active");
  const [formCategory, setFormCategory] = useState("");
  const [formProduction, setFormProduction] = useState("10");
  const [formQc, setFormQc] = useState("5");
  const [detailTab, setDetailTab] = useState<"overview" | "analytics">("overview");
  const [analytics, setAnalytics] = useState<{
    totals: {
      mainOrders: number;
      categoryOrders: number;
      totalImages: number;
      completedFiles: number;
      avgProductionMinutes: number | null;
      avgQcMinutes: number | null;
      avgGapMinutes: number | null;
      issueRatePer100: number | null;
    };
    categories: Array<{
      imageCategory: string;
      targetProductionMinutes: number;
      orderCount: number;
      avgGapMinutes: number | null;
      avgActualMinutes: number | null;
    }>;
    recentOrders: Array<{
      id: string;
      folderName: string;
      status: string;
      registeredAt: string;
      avgGapMinutes: number | null;
      issueCount: number;
    }>;
  } | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const hasLoadedListRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  const listRequestRef = useRef<AbortController | null>(null);
  const detailRequestRef = useRef<AbortController | null>(null);
  const analyticsRequestRef = useRef<AbortController | null>(null);
  selectedIdRef.current = selectedId;

  const computedAverage = useMemo(() => {
    const prod = Number(formProduction);
    const qc = Number(formQc);
    if (!Number.isFinite(prod) || !Number.isFinite(qc)) return 0;
    return prod + qc;
  }, [formProduction, formQc]);

  const loadList = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    setError("");
    listRequestRef.current?.abort();
    const controller = new AbortController();
    listRequestRef.current = controller;
    try {
      const q = search ? `?search=${encodeURIComponent(search)}` : "";
      const res = await fetch(`/api/clients${q}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) {
        setError(data.error ?? "Failed to load clients");
        setClients([]);
        setSummary(null);
      } else {
        setClients(data.clients ?? []);
        setSummary(data.summary ?? null);
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setError("Failed to load clients");
      }
    } finally {
      if (listRequestRef.current === controller) {
        listRequestRef.current = null;
        setLoading(false);
      }
    }
  }, [search]);

  const loadDetail = useCallback(async (clientId: string, opts?: { silent?: boolean }) => {
    if (!opts?.silent) setDetailLoading(true);
    detailRequestRef.current?.abort();
    const controller = new AbortController();
    detailRequestRef.current = controller;
    try {
      const res = await fetch(`/api/clients/${clientId}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted || selectedIdRef.current !== clientId) return;
      if (res.ok) {
        setDetail(data.client ?? null);
        if (!opts?.silent) {
          setDetailTab("overview");
          setAnalytics(null);
        }
      } else {
        setDetail(null);
        setError(data.error ?? "Failed to load client details");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setError("Failed to load client details");
      }
    } finally {
      if (detailRequestRef.current === controller) {
        detailRequestRef.current = null;
        setDetailLoading(false);
      }
    }
  }, []);

  const loadAnalytics = useCallback(async (clientId: string) => {
    setAnalyticsLoading(true);
    analyticsRequestRef.current?.abort();
    const controller = new AbortController();
    analyticsRequestRef.current = controller;
    try {
      const res = await fetch(`/api/admin/clients/${clientId}/analytics`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted || selectedIdRef.current !== clientId) return;
      if (res.ok) setAnalytics(data.analytics ?? null);
      else setAnalytics(null);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setAnalytics(null);
    } finally {
      if (analyticsRequestRef.current === controller) {
        analyticsRequestRef.current = null;
        setAnalyticsLoading(false);
      }
    }
  }, []);

  const silentRefresh = useCallback(() => {
    void loadList({ silent: true });
    const id = selectedIdRef.current;
    if (id) void loadDetail(id, { silent: true });
  }, [loadList, loadDetail]);

  useEffect(() => {
    const t = setTimeout(async () => {
      await loadList({ silent: hasLoadedListRef.current });
      hasLoadedListRef.current = true;
    }, 300);
    return () => clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else {
      detailRequestRef.current?.abort();
      analyticsRequestRef.current?.abort();
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  useEffect(() => {
    return () => {
      listRequestRef.current?.abort();
      detailRequestRef.current?.abort();
      analyticsRequestRef.current?.abort();
    };
  }, []);

  useRealtime(silentRefresh);

  function resetClientForm(client?: ClientDetail | ClientSummaryRow | null) {
    setFormName(client?.name ?? "");
    setFormCode(client && "code" in client ? client.code ?? "" : "");
    setFormContact(client && "contactPerson" in client ? client.contactPerson ?? "" : "");
    setFormEmail(client && "email" in client ? client.email ?? "" : "");
    setFormPhone(client && "phone" in client ? client.phone ?? "" : "");
    setFormStatus(client?.status ?? "active");
  }

  function resetCategoryForm(category?: ClientCategory | null) {
    setFormCategory(category?.imageCategory ?? "");
    setFormProduction(String(category?.productionMinutesPerImage ?? 10));
    setFormQc(String(category?.qcMinutesPerImage ?? 5));
  }

  async function handleCreateClient() {
    setSaving(true);
    setError("");
    const res = await fetch("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formName,
        code: formCode || null,
        contactPerson: formContact || null,
        email: formEmail || null,
        phone: formPhone || null,
        status: formStatus,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Failed to create client");
      return;
    }
    setCreateOpen(false);
    setSuccess(`Client "${data.client.name}" created`);
    await loadList({ silent: true });
    setSelectedId(data.client.id);
  }

  async function handleUpdateClient() {
    if (!selectedId) return;
    setSaving(true);
    setError("");
    const res = await fetch(`/api/clients/${selectedId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formName,
        code: formCode || null,
        contactPerson: formContact || null,
        email: formEmail || null,
        phone: formPhone || null,
        status: formStatus,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Failed to update client");
      return;
    }
    setEditClientOpen(false);
    setSuccess(`Client "${data.client.name}" updated`);
    await loadList({ silent: true });
    await loadDetail(selectedId, { silent: true });
  }

  async function handleSaveCategory() {
    if (!selectedId) return;
    setSaving(true);
    setError("");
    const payload = {
      imageCategory: formCategory,
      productionMinutesPerImage: Number(formProduction),
      qcMinutesPerImage: Number(formQc),
    };

    const res = editCategory
      ? await fetch(`/api/client-target-times/${editCategory.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await fetch(`/api/clients/${selectedId}/categories`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Failed to save category");
      return;
    }
    setAddCategoryOpen(false);
    setEditCategory(null);
    setSuccess(editCategory ? "Category timing updated" : "Category added");
    await loadList({ silent: true });
    await loadDetail(selectedId, { silent: true });
  }

  return (
    <div className="w-full max-w-full space-y-6 animate-fade-in">
      <PageHeader
        title="Clients"
        description="Manage clients, order categories, and expected production/QC timings."
      >
        <Button
          onClick={() => {
            resetClientForm();
            setCreateOpen(true);
          }}
        >
          <Plus className="w-4 h-4" />
          Create New Client
        </Button>
      </PageHeader>

      {error && <ErrorState message={error} />}
      {success && <SuccessAlert message={success} />}

      {summary && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total Clients" value={summary.totalClients} />
          <StatCard label="Active Orders" value={summary.activeOrders} />
          <StatCard label="Orders Linked" value={summary.totalOrdersLinked} />
          <StatCard label="Client Categories" value={summary.totalCategories} />
        </div>
      )}

      <div className="relative w-full max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <Input
          className="pl-10"
          placeholder="Search clients by name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <LoadingState />
      ) : clients.length === 0 ? (
        <EmptyState message="No clients yet. Create a client or run pnpm db:seed to import target-time data." />
      ) : (
        <div className="grid w-full min-w-0 grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
          <Card className="!p-0 min-w-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Orders</th>
                    <th>Active</th>
                    <th>Categories</th>
                    <th>Last Order</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {clients.map((client) => (
                    <tr
                      key={client.id}
                      onClick={() => setSelectedId(client.id)}
                      className={cn("cursor-pointer", selectedId === client.id && "bg-primary-muted/40")}
                    >
                      <td className="font-medium">{client.name}</td>
                      <td className="tabular-nums">{client.totalOrders || "—"}</td>
                      <td className="tabular-nums">{client.activeOrders || "—"}</td>
                      <td className="tabular-nums">{client.categoriesCount || "—"}</td>
                      <td className="text-xs">{formatDate(client.lastOrderDate)}</td>
                      <td>
                        {client.status === "active" ? (
                          <StatusBadge status="active" />
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-gray-200/80 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                            Inactive
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="min-h-[420px] min-w-0">
            {!selectedId ? (
              <EmptyState message="Select a client to view details, categories, and linked orders" />
            ) : detailLoading && !detail ? (
              <LoadingState message="Loading client…" />
            ) : !detail ? (
              <EmptyState message="Client details unavailable" />
            ) : (
              <div className="space-y-5">
                <CardHeader className="!mb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-primary" />
                        {detail.name}
                      </CardTitle>
                      <p className="text-xs text-muted-foreground mt-1">
                        {detail.code ? `Code: ${detail.code}` : "No code"} · Created {formatDate(detail.createdAt)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        resetClientForm(detail);
                        setEditClientOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                  </div>
                </CardHeader>

                {showAnalytics ? (
                  <div className="flex gap-2 border-b border-border/60 pb-1">
                    {(["overview", "analytics"] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          setDetailTab(tab);
                          if (tab === "analytics" && selectedId && !analytics) {
                            void loadAnalytics(selectedId);
                          }
                        }}
                        className={cn(
                          "rounded-t-md px-3 py-1.5 text-xs font-medium capitalize",
                          detailTab === tab
                            ? "bg-card border border-border/60 border-b-transparent -mb-px text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                ) : null}

                {detailTab === "analytics" && showAnalytics ? (
                  analyticsLoading ? (
                    <LoadingState message="Loading analytics…" />
                  ) : !analytics ? (
                    <EmptyState message="No analytics available for this client." />
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3">
                        <StatCard label="Main orders" value={analytics.totals.mainOrders} />
                        <StatCard label="Total images" value={analytics.totals.totalImages} />
                        <StatCard
                          label="Avg production"
                          value={
                            analytics.totals.avgProductionMinutes != null
                              ? formatMinutes(analytics.totals.avgProductionMinutes)
                              : "—"
                          }
                        />
                        <StatCard
                          label="Avg gap"
                          value={
                            analytics.totals.avgGapMinutes != null
                              ? formatMinutes(analytics.totals.avgGapMinutes)
                              : "—"
                          }
                        />
                        <StatCard label="QC completed files" value={analytics.totals.completedFiles} />
                        <StatCard
                          label="Issue rate"
                          value={
                            analytics.totals.issueRatePer100 != null
                              ? `${analytics.totals.issueRatePer100}/100`
                              : "—"
                          }
                        />
                      </div>
                      {analytics.categories.length > 0 ? (
                        <div>
                          <h3 className="text-sm font-semibold mb-2">Category gaps</h3>
                          <div className="overflow-x-auto rounded-lg border border-border/60">
                            <table className="table-base text-xs">
                              <thead>
                                <tr>
                                  <th>Category</th>
                                  <th>Orders</th>
                                  <th>Target prod</th>
                                  <th>Avg actual</th>
                                  <th>Avg gap</th>
                                </tr>
                              </thead>
                              <tbody>
                                {analytics.categories.map((cat) => (
                                  <tr key={cat.imageCategory}>
                                    <td className="font-medium">{cat.imageCategory}</td>
                                    <td>{cat.orderCount}</td>
                                    <td>{formatMinutes(cat.targetProductionMinutes)}</td>
                                    <td>
                                      {cat.avgActualMinutes != null
                                        ? formatMinutes(cat.avgActualMinutes)
                                        : "—"}
                                    </td>
                                    <td
                                      className={cn(
                                        (cat.avgGapMinutes ?? 0) > 0.5 ? "text-danger font-medium" : ""
                                      )}
                                    >
                                      {cat.avgGapMinutes != null
                                        ? formatMinutes(cat.avgGapMinutes)
                                        : "—"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : null}
                      {analytics.recentOrders.length > 0 ? (
                        <div>
                          <h3 className="text-sm font-semibold mb-2">Recent main orders</h3>
                          <div className="space-y-2">
                            {analytics.recentOrders.map((order) => (
                              <div
                                key={order.id}
                                className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 text-xs"
                              >
                                <div>
                                  <div className="font-medium">{order.folderName}</div>
                                  <div className="text-muted-foreground">
                                    {formatDate(order.registeredAt)} · {order.status}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div>
                                    Gap:{" "}
                                    {order.avgGapMinutes != null
                                      ? formatMinutes(order.avgGapMinutes)
                                      : "—"}
                                  </div>
                                  <div className="text-muted-foreground">{order.issueCount} issues</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )
                ) : (
                <>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard label="Total orders" value={detail.totalOrders || "—"} />
                  <StatCard label="Active orders" value={detail.activeOrders || "—"} />
                  <StatCard label="Completed" value={detail.completedOrders || "—"} />
                  <StatCard label="Last order" value={formatDate(detail.lastOrderDate)} />
                </div>

                {(detail.contactPerson || detail.email || detail.phone) && (
                  <div className="text-xs text-muted-foreground space-y-1 border border-border/60 rounded-lg p-3 bg-background/40">
                    {detail.contactPerson && <p>Contact: {detail.contactPerson}</p>}
                    {detail.email && <p>Email: {detail.email}</p>}
                    {detail.phone && <p>Phone: {detail.phone}</p>}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-semibold text-foreground">Order Categories</h3>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        resetCategoryForm();
                        setEditCategory(null);
                        setAddCategoryOpen(true);
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Category
                    </Button>
                  </div>

                  {detail.categories.length === 0 ? (
                    <EmptyState message="No categories yet. Add a category with production and QC timings." />
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-border/60">
                      <table className="table-base text-sm">
                        <thead>
                          <tr>
                            <th>Category</th>
                            <th>Avg</th>
                            <th>Prod</th>
                            <th>QC</th>
                            <th>Orders</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.categories.map((cat) => (
                            <tr key={cat.id}>
                              <td className="font-medium">{cat.imageCategory}</td>
                              <td className="tabular-nums">{formatMinutes(cat.targetMinutesPerImage)}</td>
                              <td className="tabular-nums text-muted-foreground">
                                {formatMinutes(cat.productionMinutesPerImage)}
                              </td>
                              <td className="tabular-nums text-muted-foreground">
                                {formatMinutes(cat.qcMinutesPerImage)}
                              </td>
                              <td className="tabular-nums">{cat.linkedOrderCount || "—"}</td>
                              <td>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    resetCategoryForm(cat);
                                    setEditCategory(cat);
                                    setAddCategoryOpen(true);
                                  }}
                                >
                                  Edit
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-foreground mb-3">Linked Orders</h3>
                  {detail.orders.length === 0 ? (
                    <EmptyState message="No orders linked to this client yet." />
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-border/60 max-h-64">
                      <table className="table-base text-sm">
                        <thead className="sticky top-0 bg-card z-10">
                          <tr>
                            <th>Order</th>
                            <th>Category</th>
                            <th>Status</th>
                            <th>Team</th>
                            <th>Registered</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.orders.map((order) => (
                            <tr key={order.id}>
                              <td className="font-medium max-w-[160px] truncate" title={order.folderName}>
                                {order.folderName}
                                {order.isPriority && (
                                  <span className="ml-1.5 inline-flex rounded-full border border-amber-200/70 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                                    Priority
                                  </span>
                                )}
                              </td>
                              <td className="text-xs">{order.category ?? "—"}</td>
                              <td>
                                <StatusBadge status={order.status} />
                              </td>
                              <td className="text-xs text-muted-foreground max-w-[120px] truncate">
                                {[...order.designers, ...order.qcs].join(", ") || "—"}
                              </td>
                              <td className="text-xs whitespace-nowrap">{formatDate(order.registeredAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                </>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {createOpen && (
        <ModalShell title="Create New Client" onClose={() => setCreateOpen(false)}>
          <div className="space-y-4">
            <div>
              <Label>Client name *</Label>
              <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="Client name" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Client code</Label>
                <Input value={formCode} onChange={(e) => setFormCode(e.target.value)} placeholder="Optional" />
              </div>
              <div>
                <Label>Status</Label>
                <select className="input-base" value={formStatus} onChange={(e) => setFormStatus(e.target.value)}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div>
              <Label>Contact person</Label>
              <Input value={formContact} onChange={(e) => setFormContact(e.target.value)} placeholder="Optional" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Email</Label>
                <Input type="email" value={formEmail} onChange={(e) => setFormEmail(e.target.value)} placeholder="Optional" />
              </div>
              <div>
                <Label>Phone</Label>
                <Input value={formPhone} onChange={(e) => setFormPhone(e.target.value)} placeholder="Optional" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void handleCreateClient()} loading={saving} disabled={!formName.trim()}>
                Create Client
              </Button>
            </div>
          </div>
        </ModalShell>
      )}

      {editClientOpen && detail && (
        <ModalShell title="Edit Client" onClose={() => setEditClientOpen(false)}>
          <div className="space-y-4">
            <div>
              <Label>Client name *</Label>
              <Input value={formName} onChange={(e) => setFormName(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Client code</Label>
                <Input value={formCode} onChange={(e) => setFormCode(e.target.value)} />
              </div>
              <div>
                <Label>Status</Label>
                <select className="input-base" value={formStatus} onChange={(e) => setFormStatus(e.target.value)}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div>
              <Label>Contact person</Label>
              <Input value={formContact} onChange={(e) => setFormContact(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Email</Label>
                <Input type="email" value={formEmail} onChange={(e) => setFormEmail(e.target.value)} />
              </div>
              <div>
                <Label>Phone</Label>
                <Input value={formPhone} onChange={(e) => setFormPhone(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setEditClientOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void handleUpdateClient()} loading={saving} disabled={!formName.trim()}>
                Save Changes
              </Button>
            </div>
          </div>
        </ModalShell>
      )}

      {addCategoryOpen && detail && (
        <ModalShell
          title={editCategory ? "Edit Category Timing" : "Add Category"}
          onClose={() => {
            setAddCategoryOpen(false);
            setEditCategory(null);
          }}
        >
          <div className="space-y-4">
            <div>
              <Label>Category name *</Label>
              <Input
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                placeholder="e.g. Retouch, Ghost Mannequin"
              />
            </div>
            <TimingFields
              production={formProduction}
              qc={formQc}
              onProductionChange={setFormProduction}
              onQcChange={setFormQc}
              average={computedAverage}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setAddCategoryOpen(false);
                  setEditCategory(null);
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void handleSaveCategory()}
                loading={saving}
                disabled={!formCategory.trim() || computedAverage <= 0}
              >
                {editCategory ? "Update Timing" : "Add Category"}
              </Button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
