import type { UserRole } from "@/lib/session-types";

/** Post-login and role-mismatch redirect targets for dashboard routes. */
export const ADMIN_HOME = "/admin/overview";
export const SHIFT_INCHARGE_HOME = "/shift-incharge/shift-dashboard";
export const EMPLOYEE_HOME = "/employee/dashboard";

export function homeForRole(role: UserRole): string {
  if (role === "admin") return ADMIN_HOME;
  if (role === "shift_incharge" || role === "accounts") return SHIFT_INCHARGE_HOME;
  return EMPLOYEE_HOME;
}
