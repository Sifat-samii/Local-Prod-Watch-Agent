import { employeeIdFromAssignmentLabel, isShiftLeadDesignation } from "./employee-directory";
import { evaluateEditingPaceStatus } from "./performance";
import type { ShiftEmployeeRow } from "./shift-employee-rows";

export type ShiftEmployeePaceStatus = "slow" | "active" | null;

type WorkflowItemForPace = {
  status: string;
  designerName: string | null;
  qcName: string | null;
  inProgressAt: Date | null;
  qcInProgressAt: Date | null;
  targetEditMinutes?: number | null;
};

type CategoryOrderForPace = {
  avgEditMinutes: number | null;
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

export function buildLiveDesignerPaceByLabel(
  categoryOrders: CategoryOrderForPace[],
  now: Date
): Map<string, string> {
  const byDesigner = new Map<string, { totalTarget: number; totalActual: number }>();

  for (const order of categoryOrders) {
    for (const item of order.workflowItems) {
      if (item.status !== "in_progress" || !item.designerName || !item.inProgressAt) continue;
      const targetMinutes = item.targetEditMinutes ?? order.avgEditMinutes ?? 0;
      if (targetMinutes <= 0) continue;
      const actualMinutes = Math.max(0, (now.getTime() - item.inProgressAt.getTime()) / 60000);
      const cur = byDesigner.get(item.designerName) ?? { totalTarget: 0, totalActual: 0 };
      cur.totalTarget += targetMinutes;
      cur.totalActual += actualMinutes;
      byDesigner.set(item.designerName, cur);
    }
  }

  const paceByLabel = new Map<string, string>();
  for (const [designerName, totals] of byDesigner.entries()) {
    paceByLabel.set(designerName, evaluateEditingPaceStatus(totals.totalTarget, totals.totalActual));
  }
  return paceByLabel;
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
  row: Pick<
    ShiftEmployeeRow,
    "employeeKey" | "employeeId" | "role" | "activeFileCount" | "designation"
  >,
  labelsByEmployeeKey: Map<string, { designerLabels: Set<string>; qcLabels: Set<string> }>,
  designerPaceByLabel: Map<string, string>,
  qcPaceByLabel: Map<string, string>
): ShiftEmployeePaceStatus {
  if (row.activeFileCount <= 0) return null;

  const key = row.employeeId ?? row.employeeKey;
  const entry = labelsByEmployeeKey.get(key);
  if (!entry) return null;

  const tracksBothRoles = isShiftLeadDesignation(row.designation);
  const labels = tracksBothRoles
    ? new Set([...entry.designerLabels, ...entry.qcLabels])
    : row.role === "designer"
      ? entry.designerLabels
      : entry.qcLabels;
  if (labels.size === 0) return null;

  const statuses = [...labels]
    .flatMap((label) => {
      const designerStatus = designerPaceByLabel.get(label);
      const qcStatus = qcPaceByLabel.get(label);
      if (tracksBothRoles) {
        return [designerStatus, qcStatus].filter((status): status is string => !!status);
      }
      const paceByLabel = row.role === "designer" ? designerPaceByLabel : qcPaceByLabel;
      const status = paceByLabel.get(label);
      return status ? [status] : [];
    })
    .filter((status): status is string => !!status);

  if (statuses.some((status) => status === "slow" || status === "critical")) return "slow";
  if (statuses.some((status) => status === "pro_active" || status === "active")) return "active";
  return null;
}

export function attachShiftEmployeePaceStatuses(
  rows: ShiftEmployeeRow[],
  input: {
    categoryOrders: CategoryOrderForPace[];
    assignments: AssignmentInputForPace[];
    now: Date;
  }
): ShiftEmployeeRow[] {
  const designerPaceByLabel = buildLiveDesignerPaceByLabel(input.categoryOrders, input.now);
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
