import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { OperationsWorkspace } from "@/components/admin/operations/operations-workspace";

export default function AdminOrdersPage() {
  return <Suspense fallback={<LoadingState message="Loading orders…"/>}><OperationsWorkspace mode="orders" /></Suspense>;
}
