import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  findSeedEmployeeById,
  getLoginRoleForDesignation,
  isDesignerDesignation,
} from "@/lib/employee-directory";

export async function GET(req: NextRequest) {
  const employeeId = req.nextUrl.searchParams.get("employeeId")?.trim();
  if (!employeeId) {
    return NextResponse.json({ employee: null });
  }

  const employee =
    (await prisma.employee.findUnique({
      where: { employeeId },
      select: {
        employeeId: true,
        name: true,
        designation: true,
      },
    })) ?? findSeedEmployeeById(employeeId);

  if (!employee) {
    return NextResponse.json({ employee: null });
  }

  const loginRole = getLoginRoleForDesignation(employee.designation);
  const designer = isDesignerDesignation(employee.designation);

  return NextResponse.json({
    employee: {
      ...employee,
      canLogin: Boolean(loginRole) && !designer,
      loginRole,
      restrictedReason: designer
        ? "Designers are not allowed to sign in"
        : loginRole
          ? null
          : "This employee is not allowed to sign in",
    },
  });
}
