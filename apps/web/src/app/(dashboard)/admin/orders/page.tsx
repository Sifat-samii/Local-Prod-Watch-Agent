import { PageHeader } from "@/components/ui";
import { OrderOverview } from "@/components/orders/order-overview";

export default function AdminOrdersPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Orders Analysis"
        description="Main-order tree, category drill-down, QC progress, and issue summary."
      />
      <OrderOverview
        readOnly
        liveWorkflowHref="/admin/workflow"
        timeTrackingHref="/admin/time-tracking"
      />
    </div>
  );
}
