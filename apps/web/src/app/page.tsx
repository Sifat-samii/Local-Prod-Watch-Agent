import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { ADMIN_HOME, SHIFT_INCHARGE_HOME } from "@/lib/dashboard-routes";

export default async function HomePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  redirect(session.role === "admin" ? ADMIN_HOME : SHIFT_INCHARGE_HOME);
}
