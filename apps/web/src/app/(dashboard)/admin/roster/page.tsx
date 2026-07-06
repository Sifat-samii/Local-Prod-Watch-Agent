import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import AdminRosterContent from "./roster-content";

export default function AdminRosterPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading roster…" />}>
      <AdminRosterContent />
    </Suspense>
  );
}
