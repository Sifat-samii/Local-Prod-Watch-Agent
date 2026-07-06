import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import AdminEmployeeDetailContent from "./employee-detail-content";

export default function AdminEmployeeDetailPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading employee…" />}>
      <AdminEmployeeDetailContent />
    </Suspense>
  );
}
