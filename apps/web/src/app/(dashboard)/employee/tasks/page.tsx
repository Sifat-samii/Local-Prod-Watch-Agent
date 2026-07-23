import { Suspense } from "react";
import { EmployeeTasksPage } from "@/components/employee/employee-tasks-page";
import { LoadingState } from "@/components/ui";

export default function EmployeeTasksRoute() {
  return (
    <Suspense fallback={<LoadingState message="Loading your tasks…" />}>
      <EmployeeTasksPage />
    </Suspense>
  );
}
