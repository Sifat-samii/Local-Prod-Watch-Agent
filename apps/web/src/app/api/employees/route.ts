import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  canAssignEmployeeAs,
  employeeMatchesQuery,
  formatEmployeeAssignment,
  type AssignmentRole,
  type EmployeeRecord,
} from "@/lib/employee-directory";

function parseRole(value: string | null): AssignmentRole | null {
  if (value === "designer" || value === "qc") return value;
  return null;
}

export async function GET(req: NextRequest) {
  try {
    await requireSession(["shift_incharge", "admin"]);
    const role = parseRole(req.nextUrl.searchParams.get("role"));
    const query = req.nextUrl.searchParams.get("q") ?? "";

    const employees = (await prisma.employee.findMany({
      orderBy: [{ name: "asc" }, { employeeId: "asc" }],
    })) as EmployeeRecord[];

    const filtered = employees
      .filter((employee) => !role || canAssignEmployeeAs(employee, role))
      .filter((employee) => !role || employeeMatchesQuery(employee, role, query))
      .map((employee) => ({
        name: employee.name,
        employeeId: employee.employeeId,
        designation: employee.designation,
        assignmentName: role ? formatEmployeeAssignment(employee, role) : null,
      }));

    return NextResponse.json({ employees: filtered });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
