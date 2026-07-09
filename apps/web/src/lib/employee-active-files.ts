import { prisma } from "./db";
import { employeeIdFromAssignmentLabel, type AssignmentRole } from "./employee-directory";

export async function getActiveFileCountsByEmployeeId(
  role: AssignmentRole
): Promise<Map<string, number>> {
  const items = await prisma.workflowItem.findMany({
    where: {
      status: role === "designer" ? "in_progress" : "qc_in_progress",
      ...(role === "designer" ? { designerName: { not: null } } : { qcName: { not: null } }),
    },
    select: {
      designerName: true,
      qcName: true,
    },
  });

  const counts = new Map<string, number>();
  for (const item of items) {
    const label = role === "designer" ? item.designerName : item.qcName;
    if (!label) continue;
    const employeeId = employeeIdFromAssignmentLabel(label);
    if (!employeeId) continue;
    counts.set(employeeId, (counts.get(employeeId) ?? 0) + 1);
  }

  return counts;
}
