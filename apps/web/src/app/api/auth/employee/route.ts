import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  findSeedEmployeeById,
  getLoginRoleForDesignation,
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
        isActive: true,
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
  const inactive = "isActive" in employee && employee.isActive === false;
  const canLogin = Boolean(loginRole) && !inactive;

  return NextResponse.json({
    employee: {
      employeeId: employee.employeeId,
      name: employee.name,
      designation: employee.designation,
      canLogin,
      loginRole,
      restrictedReason: inactive
        ? "This employee account is inactive"
        : loginRole
          ? null
          : "This employee is not allowed to sign in",
    },
  });
}
