import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import AdminEmployeesContent from "./employees-content";

export default function AdminEmployeesPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading employees…" />}>
      <AdminEmployeesContent />
    </Suspense>
  );
}
