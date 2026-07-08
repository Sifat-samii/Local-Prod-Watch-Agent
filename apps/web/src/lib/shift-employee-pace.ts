import { employeeIdFromAssignmentLabel } from "./employee-directory";
import { evaluateEditingPaceStatus } from "./performance";
import type { ShiftEmployeeRow } from "./shift-employee-rows";

export type ShiftEmployeePaceStatus = "slow" | "active" | null;

type WorkflowItemForPace = {
  status: string;
  designerName: string | null;
  qcName: string | null;
  qcInProgressAt: Date | null;
};

type CategoryOrderForPace = {
  qcMinutesPerImage: number | null;
  workflowItems: WorkflowItemForPace[];
};

type AssignmentInputForPace = {
  designers: Array<{ designerName: string }>;
  qcs: Array<{ qcName: string }>;
};

function employeeKeyFromLabel(label: string): string {
  return employeeIdFromAssignmentLabel(label) ?? `unregistered:${label}`;
}

export function buildLatestDesignerPaceByLabel(
  performances: Array<{ designerName: string; status: string; hourStart: Date }>
): Map<string, string> {
  const latest = new Map<string, { status: string; hourStart: Date }>();
  for (const row of performances) {
    const cur = latest.get(row.designerName);
    if (!cur || row.hourStart > cur.hourStart) {
      latest.set(row.designerName, { status: row.status, hourStart: row.hourStart });
    }
  }
  return new Map([...latest.entries()].map(([label, value]) => [label, value.status]));
}

export function buildQcPaceByLabel(
  categoryOrders: CategoryOrderForPace[],
  now: Date
): Map<string, string> {
  const byQc = new Map<string, { totalTarget: number; totalActual: number }>();

  for (const order of categoryOrders) {
    const targetMinutes = order.qcMinutesPerImage ?? 0;
    for (const item of order.workflowItems) {
      if (item.status !== "qc_in_progress" || !item.qcName || !item.qcInProgressAt) continue;
      const actualMinutes = (now.getTime() - item.qcInProgressAt.getTime()) / 60000;
      const cur = byQc.get(item.qcName) ?? { totalTarget: 0, totalActual: 0 };
      if (targetMinutes > 0) cur.totalTarget += targetMinutes;
      cur.totalActual += actualMinutes;
      byQc.set(item.qcName, cur);
    }
  }

  const paceByLabel = new Map<string, string>();
  for (const [qcName, totals] of byQc.entries()) {
    if (totals.totalTarget <= 0) continue;
    paceByLabel.set(qcName, evaluateEditingPaceStatus(totals.totalTarget, totals.totalActual));
  }
  return paceByLabel;
}

export function buildAssignmentLabelsByEmployeeKey(
  assignments: AssignmentInputForPace[]
): Map<string, { designerLabels: Set<string>; qcLabels: Set<string> }> {
  const map = new Map<string, { designerLabels: Set<string>; qcLabels: Set<string> }>();

  const touch = (key: string) => {
    let entry = map.get(key);
    if (!entry) {
      entry = { designerLabels: new Set(), qcLabels: new Set() };
      map.set(key, entry);
    }
    return entry;
  };

  for (const order of assignments) {
    for (const designer of order.designers) {
      touch(employeeKeyFromLabel(designer.designerName)).designerLabels.add(designer.designerName);
    }
    for (const qc of order.qcs) {
      touch(employeeKeyFromLabel(qc.qcName)).qcLabels.add(qc.qcName);
    }
  }

  return map;
}


export function resolveShiftEmployeePaceStatus(
  row: Pick<ShiftEmployeeRow, "employeeKey" | "employeeId" | "role" | "activeFileCount">,
  labelsByEmployeeKey: Map<string, { designerLabels: Set<string>; qcLabels: Set<string> }>,
  designerPaceByLabel: Map<string, string>,
  qcPaceByLabel: Map<string, string>
): ShiftEmployeePaceStatus {
  if (row.activeFileCount <= 0) return null;

  const key = row.employeeId ?? row.employeeKey;
  const labels =
    row.role === "designer"
      ? labelsByEmployeeKey.get(key)?.designerLabels
      : labelsByEmployeeKey.get(key)?.qcLabels;
  if (!labels || labels.size === 0) return null;

  const paceByLabel = row.role === "designer" ? designerPaceByLabel : qcPaceByLabel;
  const statuses = [...labels]
    .map((label) => paceByLabel.get(label))
    .filter((status): status is string => !!status);

  if (statuses.some((status) => status === "slow" || status === "critical")) return "slow";
  if (statuses.some((status) => status === "pro_active" || status === "active")) return "active";
  return null;
}

export function attachShiftEmployeePaceStatuses(
  rows: ShiftEmployeeRow[],
  input: {
    performances: Array<{ designerName: string; status: string; hourStart: Date }>;
    categoryOrders: CategoryOrderForPace[];
    assignments: AssignmentInputForPace[];
    now: Date;
  }
): ShiftEmployeeRow[] {
  const designerPaceByLabel = buildLatestDesignerPaceByLabel(input.performances);
  const qcPaceByLabel = buildQcPaceByLabel(input.categoryOrders, input.now);
  const labelsByEmployeeKey = buildAssignmentLabelsByEmployeeKey(input.assignments);

  return rows.map((row) => ({
    ...row,
    paceStatus: resolveShiftEmployeePaceStatus(
      row,
      labelsByEmployeeKey,
      designerPaceByLabel,
      qcPaceByLabel
    ),
  }));
}
