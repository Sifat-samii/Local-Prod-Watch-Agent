import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { homeForRole } from "@/lib/dashboard-routes";
import { Qc2Page } from "@/components/qc2/qc2-page";

/** QC2 is Shift Incharge only — Accounts and other roles are redirected. */
export default async function ShiftInchargeQc2Page() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "shift_incharge") {
    redirect(homeForRole(session.role));
  }
  return <Qc2Page />;
}
