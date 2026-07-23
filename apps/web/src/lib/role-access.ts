import type { UserRole } from "@/lib/session-types";

/** Shift Incharge page APIs shared with Accounts (Dashboard, Workflow, Clients, Time, Performance). */
export const OPERATOR_ROLES: UserRole[] = ["shift_incharge", "admin", "accounts"];

/** Orders registration/assignment mutations and QC2 — not Accounts. */
export const FLOOR_LEAD_ROLES: UserRole[] = ["shift_incharge", "admin"];

/** Admin Orders list/detail GET — view-only for Accounts. */
export const ADMIN_ORDERS_READ_ROLES: UserRole[] = ["admin", "accounts"];

export function isUserRole(role: string): role is UserRole {
  return (
    role === "admin" ||
    role === "shift_incharge" ||
    role === "employee" ||
    role === "accounts"
  );
}
