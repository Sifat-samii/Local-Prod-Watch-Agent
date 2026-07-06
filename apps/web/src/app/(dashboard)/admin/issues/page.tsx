import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import AdminIssuesContent from "./issues-content";

export default function AdminIssuesPage() {
  return (
    <Suspense fallback={<LoadingState message="Loading quality issues…" />}>
      <AdminIssuesContent />
    </Suspense>
  );
}
