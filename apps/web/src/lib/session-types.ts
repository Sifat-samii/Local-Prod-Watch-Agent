export type UserRole = "admin" | "shift_incharge";

export interface SessionUser {
  id: string;
  username: string;
  role: UserRole;
}
