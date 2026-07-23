export type UserRole = "admin" | "shift_incharge" | "employee" | "accounts";

export interface SessionUser {
  id: string;
  username: string;
  role: UserRole;
  /** Employee designation when the login maps to an employee record. */
  designation?: string;
}
