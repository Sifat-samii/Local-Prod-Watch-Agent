import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { OperationsWorkspace } from "@/components/admin/operations/operations-workspace";

export default function AdminWorkflowPage() {
  return <Suspense fallback={<LoadingState message="Loading workflow…"/>}><OperationsWorkspace mode="workflow" /></Suspense>;
}
