import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { homeForRole } from "@/lib/dashboard-routes";
import { Qc2Page } from "@/components/qc2/qc2-page";

/** QC2 Final Delivery is Admin only on this route — Accounts is never allowed. */
export default async function AdminQc2Page() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") {
    redirect(homeForRole(session.role));
  }
  return <Qc2Page />;
}
