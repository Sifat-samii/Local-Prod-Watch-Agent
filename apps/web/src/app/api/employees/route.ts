import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { OPERATOR_ROLES } from "@/lib/role-access";
import { prisma } from "@/lib/db";
import {
  canAssignEmployeeAs,
  employeeMatchesQuery,
  formatEmployeeAssignment,
  type AssignmentRole,
  type EmployeeRecord,
} from "@/lib/employee-directory";
import { getEmployeeShiftAssignmentLabels } from "@/lib/weekly-shift-assignments";
import { getActiveFileCountsByEmployeeId } from "@/lib/employee-active-files";

function parseRole(value: string | null): AssignmentRole | null {
  if (value === "designer" || value === "qc") return value;
  return null;
}

export async function GET(req: NextRequest) {
  try {
    await requireSession(OPERATOR_ROLES);
    const role = parseRole(req.nextUrl.searchParams.get("role"));
    const query = req.nextUrl.searchParams.get("q") ?? "";

    const employees = (await prisma.employee.findMany({
      where: { isActive: true },
      orderBy: [{ name: "asc" }, { employeeId: "asc" }],
    })) as EmployeeRecord[];
    const shiftLabels = await getEmployeeShiftAssignmentLabels(
      prisma,
      employees.map((employee) => employee.employeeId)
    );
    const activeFileCounts = role
      ? await getActiveFileCountsByEmployeeId(role)
      : new Map<string, number>();

    const filtered = employees
      .filter((employee) => !role || canAssignEmployeeAs(employee, role))
      .filter((employee) => !role || employeeMatchesQuery(employee, role, query))
      .map((employee) => {
        const shift = shiftLabels.get(employee.employeeId);
        return {
          name: employee.name,
          employeeId: employee.employeeId,
          designation: employee.designation,
          assignmentName: role ? formatEmployeeAssignment(employee, role) : null,
          weeklyShiftLabel: shift?.label ?? null,
          weeklyShiftWeek: shift?.weekLabel ?? null,
          weeklyShiftStartsAt: shift?.startsAt ?? null,
          weeklyShiftEndsAt: shift?.endsAt ?? null,
          weeklyShiftRealtime: shift?.realtime ?? false,
          activeFileCount: role ? activeFileCounts.get(employee.employeeId) ?? 0 : 0,
        };
      });

    return NextResponse.json({ employees: filtered });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
