import { redirect } from "next/navigation";
import { EMPLOYEE_HOME } from "@/lib/dashboard-routes";

export default function EmployeeIndexPage() {
  redirect(EMPLOYEE_HOME);
}
