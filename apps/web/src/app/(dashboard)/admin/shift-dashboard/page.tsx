import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import AdminOverviewContent from "../overview/overview-content";

export default function AdminShiftDashboardPage() {
  return <Suspense fallback={<LoadingState message="Loading shift control room…"/>}><AdminOverviewContent variant="shift" /></Suspense>;
}
