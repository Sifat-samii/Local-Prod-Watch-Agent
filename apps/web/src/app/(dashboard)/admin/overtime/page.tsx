import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import AdminOvertimeContent from "./overtime-content";

export default function AdminOvertimePage() {
  return (
    <Suspense fallback={<LoadingState message="Loading overtime…" />}>
      <AdminOvertimeContent />
    </Suspense>
  );
}
