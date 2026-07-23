import { NextResponse } from "next/server";
import { getSessionEmployeeId, requireSession } from "@/lib/auth";
import { buildEmployeeTasks } from "@/lib/employee-portal";

export async function GET() {
  try {
    const session = await requireSession(["employee"]);
    const employeeId = getSessionEmployeeId(session);
    if (!employeeId) {
      return NextResponse.json({ error: "Employee identity missing from session" }, { status: 403 });
    }

    const tasks = await buildEmployeeTasks(employeeId);
    return NextResponse.json({ tasks });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
