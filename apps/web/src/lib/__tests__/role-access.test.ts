import { describe, expect, it } from "vitest";
import {
  ADMIN_ORDERS_READ_ROLES,
  FLOOR_LEAD_ROLES,
  OPERATOR_ROLES,
  isUserRole,
} from "@/lib/role-access";

describe("role-access helpers", () => {
  it("recognizes accounts as a valid session role", () => {
    expect(isUserRole("accounts")).toBe(true);
    expect(isUserRole("unknown")).toBe(false);
  });

  it("includes accounts on operator and admin-orders-read lists but not floor-lead", () => {
    expect(OPERATOR_ROLES).toContain("accounts");
    expect(ADMIN_ORDERS_READ_ROLES).toContain("accounts");
    expect(FLOOR_LEAD_ROLES).not.toContain("accounts");
  });
});
