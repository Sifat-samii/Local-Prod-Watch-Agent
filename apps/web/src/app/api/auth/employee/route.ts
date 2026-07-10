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

  let dbEmployee;
  try {
    dbEmployee = await prisma.employee.findUnique({
      where: { employeeId },
      select: {
        employeeId: true,
        name: true,
        designation: true,
      },
    });
  } catch (error) {
    console.error("Employee lookup database error:", error);
    return NextResponse.json(
      {
        error:
          "Unable to connect to the employee database. Please try again or contact an administrator.",
      },
      { status: 500 }
    );
  }

  const employee = dbEmployee ?? findSeedEmployeeById(employeeId);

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
