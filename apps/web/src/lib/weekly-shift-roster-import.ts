import type { PrismaClient } from "@prisma/client";
import { recordAuditEventInTransaction } from "./audit-event";
import { formatWorkDate } from "./shift-window";
import {
  compareRosterColumnEmployees,
  getRosterDesignationBucket,
  ROSTER_SECTION_LABELS,
  ROSTER_SECTION_ORDER,
  type RosterDesignationBucket,
} from "./employee-directory";

export type ShiftCode = "A" | "B" | "C";

export type RosterEmployee = {
  employeeId: string;
  employeeName: string;
  shiftCode: ShiftCode;
  sourceNote?: string;
};

export type ParsedWeekMeta = {
  weekLabel: string;
  weekStart: Date;
  weekEnd: Date;
  weekDates: string[];
};

export const SHIFT_DEFS: Record<
  ShiftCode,
  { name: string; start: string; end: string; endDayOffset: number }
> = {
  A: { name: "Shift - A", start: "07:00:00", end: "15:00:00", endDayOffset: 0 },
  B: { name: "Shift - B", start: "15:00:00", end: "23:00:00", endDayOffset: 0 },
  C: { name: "Shift - C", start: "23:00:00", end: "07:00:00", endDayOffset: 1 },
};

const TZ_OFFSET = "+06:00";
const CONFIG_ID = "default";

function normalizeCell(value: string | undefined): string {
  return (value ?? "").trim();
}

function parseRosterRows(csv: string): string[][] {
  const rows = csv
    .split(/\r?\n/)
    .map((line) => line.split(",").map(normalizeCell))
    .filter((row) => row.some(Boolean));

  const commonLeadingEmptyCells = rows.reduce((min, row) => {
    let count = 0;
    while (count < row.length && !row[count]) count++;
    return Math.min(min, count);
  }, Number.POSITIVE_INFINITY);

  if (!Number.isFinite(commonLeadingEmptyCells) || commonLeadingEmptyCells <= 0) {
    return rows;
  }

  return rows.map((row) => row.slice(commonLeadingEmptyCells));
}

function parseRosterDate(text: string): Date {
  const parsed = new Date(text.trim());
  if (!Number.isNaN(parsed.getTime())) return parsed;
  throw new Error(`Could not parse roster date: ${text}`);
}

function formatIsoDate(date: Date): string {
  return formatWorkDate(date);
}

function addDaysIso(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

export function dateTimeRoster(date: string, time: string): Date {
  return new Date(`${date}T${time}${TZ_OFFSET}`);
}

function addDays(date: Date, days: number): Date {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

/** Shift roster weeks always run Monday 00:00 through Sunday 23:59:59 (Asia/Dhaka). */
export function rosterWeekStartFor(date: Date): Date {
  const weekStart = new Date(date);
  weekStart.setHours(0, 0, 0, 0);
  const day = weekStart.getDay();
  const daysSinceMonday = day === 0 ? 6 : day - 1;
  weekStart.setDate(weekStart.getDate() - daysSinceMonday);
  return weekStart;
}

/** Inclusive Sunday end-of-day for a roster week that starts on Monday. */
export function rosterWeekEndFor(weekStart: Date): Date {
  const weekEnd = addDays(weekStart, 6);
  weekEnd.setHours(23, 59, 59, 999);
  return weekEnd;
}

export function rosterDatesForWeek(weekStart: Date): string[] {
  return Array.from({ length: 7 }, (_, index) => formatIsoDate(addDays(weekStart, index)));
}

export function weekdaysBetween(start: Date, end: Date): string[] {
  const dates: string[] = [];
  const cur = new Date(start);
  cur.setHours(0, 0, 0, 0);
  const endDay = new Date(end);
  endDay.setHours(23, 59, 59, 999);

  while (cur <= endDay) {
    dates.push(formatIsoDate(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

export function parseWeekMetaFromCsv(csv: string): ParsedWeekMeta {
  const firstLine = parseRosterRows(csv)[0]?.join(",").trim() ?? "";
  const match = firstLine.match(
    /^Week\s+([^,(]+?)\s*\(\s*(\d{1,2}\s+\w+\s+\d{4})\s+to\s+(\d{1,2}\s+\w+\s+\d{4})\s*\)/i
  );

  if (!match) {
    throw new Error(
      "CSV header must start with: Week <label> (<start date> to <end date>)"
    );
  }

  const weekLabel = match[1].trim();
  const csvStart = parseRosterDate(match[2]);
  parseRosterDate(match[3]);
  const weekStart = rosterWeekStartFor(csvStart);
  const weekEnd = rosterWeekEndFor(weekStart);
  const weekDates = rosterDatesForWeek(weekStart);

  return { weekLabel, weekStart, weekEnd, weekDates };
}

export function parseRosterCsv(csv: string): RosterEmployee[] {
  const rows = parseRosterRows(csv);

  const byEmployeeId = new Map<string, RosterEmployee>();
  let pendingNote: string | undefined;

  for (const row of rows.slice(3)) {
    const pairs: Array<{ shiftCode: ShiftCode; name: string; id: string }> = [
      { shiftCode: "A", name: row[0] ?? "", id: row[1] ?? "" },
      { shiftCode: "B", name: row[2] ?? "", id: row[3] ?? "" },
      { shiftCode: "C", name: row[4] ?? "", id: row[5] ?? "" },
    ];

    for (const pair of pairs) {
      if (pair.name && !pair.id && pair.name.toLowerCase().includes("shift change")) {
        pendingNote = pair.name;
        continue;
      }
      if (!pair.name || !pair.id) continue;

      byEmployeeId.set(pair.id, {
        employeeId: pair.id,
        employeeName: pair.name,
        shiftCode: pair.shiftCode,
        sourceNote: pendingNote,
      });
    }
  }

  return [...byEmployeeId.values()].sort((a, b) => Number(a.employeeId) - Number(b.employeeId));
}

export function shiftCodeFromHour(hour: number): ShiftCode {
  if (hour >= 7 && hour < 15) return "A";
  if (hour >= 15 && hour < 23) return "B";
  return "C";
}

export async function ensureShiftRosterConfig(
  prisma: Pick<PrismaClient, "shiftRosterConfig">
) {
  return prisma.shiftRosterConfig.upsert({
    where: { id: CONFIG_ID },
    create: { id: CONFIG_ID },
    update: {},
  });
}

export async function importWeeklyShiftRoster(
  prisma: PrismaClient,
  csv: string,
  options: {
    role: "active" | "next";
    sourceFileName?: string;
    weekLabelOverride?: string;
    audit?: {
      actorUserId: string;
      actorName?: string | null;
      requestId: string;
      reason?: string | null;
    };
  }
) {
  const meta = parseWeekMetaFromCsv(csv);
  const weekLabel = options.weekLabelOverride?.trim() || meta.weekLabel;
  const roster = parseRosterCsv(csv);

  if (roster.length === 0) {
    throw new Error("No employees found in shift roster CSV");
  }

  const existingEmployees = await prisma.employee.findMany({
    where: { employeeId: { in: roster.map((employee) => employee.employeeId) } },
    select: { employeeId: true },
  });
  const existingIds = new Set(existingEmployees.map((employee) => employee.employeeId));
  const missingEmployees = roster.filter((employee) => !existingIds.has(employee.employeeId));

  const assignmentRows = roster.flatMap((employee) => {
    const shift = SHIFT_DEFS[employee.shiftCode];
    return meta.weekDates.map((day) => {
      const endDate = addDaysIso(day, shift.endDayOffset);
      return {
        weekLabel,
        weekStart: meta.weekStart,
        weekEnd: meta.weekEnd,
        shiftCode: employee.shiftCode,
        shiftName: shift.name,
        shiftStartAt: dateTimeRoster(day, shift.start),
        shiftEndAt: dateTimeRoster(endDate, shift.end),
        employeeId: employee.employeeId,
        employeeName: employee.employeeName,
        sourceNote: employee.sourceNote,
      };
    });
  });

  const config = await prisma.shiftRosterConfig.findUnique({ where: { id: CONFIG_ID } });
  const configUpdate: { activeWeekLabel?: string; nextWeekLabel?: string | null } = {};

  if (options.role === "active") {
    configUpdate.activeWeekLabel = weekLabel;
    if (config?.nextWeekLabel === weekLabel) configUpdate.nextWeekLabel = null;
  } else {
    configUpdate.nextWeekLabel = weekLabel;
  }

  const result = {
    weekLabel,
    weekStart: meta.weekStart.toISOString(),
    weekEnd: meta.weekEnd.toISOString(),
    employeeCount: roster.length,
    assignmentCount: roster.length * meta.weekDates.length,
    role: options.role,
    sourceFileName: options.sourceFileName ?? null,
  };
  await prisma.$transaction(async (tx) => {
    if (missingEmployees.length > 0) {
      await tx.employee.createMany({
        data: missingEmployees.map((employee) => ({
          employeeId: employee.employeeId,
          name: employee.employeeName,
          designation: "Unknown",
        })),
        skipDuplicates: true,
      });
    }
    await tx.shiftRosterConfig.upsert({
      where: { id: CONFIG_ID },
      create: { id: CONFIG_ID },
      update: {},
    });
    await tx.weeklyShiftAssignment.deleteMany({ where: { weekLabel } });
    await tx.weeklyShiftAssignment.createMany({ data: assignmentRows });
    await tx.shiftRosterConfig.update({
      where: { id: CONFIG_ID },
      data: configUpdate,
    });
    if (options.audit) {
      await recordAuditEventInTransaction(tx, {
        eventType: "roster.imported",
        entityType: "WeeklyShiftAssignment",
        entityId: weekLabel,
        actorUserId: options.audit.actorUserId,
        actorName: options.audit.actorName,
        source: "api.shift-roster.upload",
        correlationId: options.audit.requestId,
        requestId: options.audit.requestId,
        reason: options.audit.reason,
        previousState: {
          activeWeekLabel: config?.activeWeekLabel ?? null,
          nextWeekLabel: config?.nextWeekLabel ?? null,
        },
        newState: result,
      });
    }
  });

  return result;
}

export type RosterWeekSummary = {
  weekLabel: string;
  weekStart: string;
  weekEnd: string;
  employeeCount: number;
  byShift: Record<ShiftCode, number>;
  onDutyToday: number;
  currentShiftCode: ShiftCode;
  currentShiftName: string;
};

type RosterOnDutyRow = {
  employeeId: string;
  employeeName?: string;
  shiftCode: string;
  shiftStartAt: Date;
  shiftEndAt: Date;
  weekStart?: Date;
  weekEnd?: Date;
};

export function resolveRosterOnDutyRowsForDate<T extends RosterOnDutyRow>(
  rows: T[],
  now: Date
): T[] {
  const firstWeekRow = rows.find((row) => row.weekStart && row.weekEnd);
  if (!firstWeekRow?.weekStart || !firstWeekRow.weekEnd) return rows;
  if (now < firstWeekRow.weekStart || now > firstWeekRow.weekEnd) return rows;

  const currentShiftCode = shiftCodeFromHour(now.getHours());
  const shift = SHIFT_DEFS[currentShiftCode];
  const workDate =
    currentShiftCode === "C" && now.getHours() < 7
      ? addDaysIso(formatIsoDate(now), -1)
      : formatIsoDate(now);
  const shiftEndDate = addDaysIso(workDate, shift.endDayOffset);
  const shiftStartAt = dateTimeRoster(workDate, shift.start);
  const shiftEndAt = dateTimeRoster(shiftEndDate, shift.end);
  const uniqueByEmployee = new Map<string, T>();

  for (const row of rows) {
    if (row.shiftCode !== currentShiftCode) continue;
    if (!uniqueByEmployee.has(row.employeeId)) uniqueByEmployee.set(row.employeeId, row);
  }

  return [...uniqueByEmployee.values()].map((row) => ({
    ...row,
    shiftStartAt,
    shiftEndAt,
  }));
}

/** Count roster assignments active at `now` (handles overnight Shift C after midnight). */
export function countRosterOnDuty(rows: RosterOnDutyRow[], now: Date): number {
  const currentShiftCode = shiftCodeFromHour(now.getHours());
  const seen = new Set<string>();
  let count = 0;
  for (const row of rows) {
    if (row.shiftCode !== currentShiftCode) continue;
    if (now < row.shiftStartAt || now >= row.shiftEndAt) continue;
    if (seen.has(row.employeeId)) continue;
    seen.add(row.employeeId);
    count++;
  }
  return count;
}

export async function summarizeRosterWeek(
  prisma: PrismaClient,
  weekLabel: string,
  now = new Date()
): Promise<RosterWeekSummary | null> {
  const rows = await prisma.weeklyShiftAssignment.findMany({
    where: { weekLabel },
    select: {
      employeeId: true,
      shiftCode: true,
      shiftName: true,
      shiftStartAt: true,
      shiftEndAt: true,
      weekStart: true,
      weekEnd: true,
    },
  });

  if (rows.length === 0) return null;

  const byShift: Record<ShiftCode, number> = { A: 0, B: 0, C: 0 };
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.shiftCode}:${row.employeeId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const code = row.shiftCode as ShiftCode;
    if (code in byShift) byShift[code]++;
  }

  const currentShiftCode = shiftCodeFromHour(now.getHours());
  const onDutyToday = countRosterOnDuty(resolveRosterOnDutyRowsForDate(rows, now), now);

  const shiftName = SHIFT_DEFS[currentShiftCode].name;
  const first = rows[0]!;

  return {
    weekLabel,
    weekStart: first.weekStart.toISOString(),
    weekEnd: first.weekEnd.toISOString(),
    employeeCount: new Set(rows.map((r) => r.employeeId)).size,
    byShift,
    onDutyToday,
    currentShiftCode,
    currentShiftName: shiftName,
  };
}

async function findRosterWeekLabelCoveringDate(
  prisma: PrismaClient,
  now: Date,
  weekLabels?: string[]
): Promise<string | null> {
  const uniqueLabels = weekLabels ? [...new Set(weekLabels.filter(Boolean))] : [];
  const row = await prisma.weeklyShiftAssignment.findFirst({
    where: {
      weekStart: { lte: now },
      weekEnd: { gte: now },
      ...(uniqueLabels.length > 0 ? { weekLabel: { in: uniqueLabels } } : {}),
    },
    orderBy: [{ weekStart: "desc" }, { weekLabel: "desc" }],
    select: { weekLabel: true },
  });

  return row?.weekLabel ?? null;
}

export async function resolveActiveRosterWeekLabel(
  prisma: PrismaClient,
  config: { activeWeekLabel: string | null; nextWeekLabel: string | null } | null,
  now = new Date()
): Promise<string | null> {
  const configuredLabels = [config?.nextWeekLabel, config?.activeWeekLabel].filter(
    (label): label is string => Boolean(label)
  );

  const configuredCurrentWeek = await findRosterWeekLabelCoveringDate(
    prisma,
    now,
    configuredLabels
  );
  if (configuredCurrentWeek) return configuredCurrentWeek;

  const importedCurrentWeek = await findRosterWeekLabelCoveringDate(prisma, now);
  return importedCurrentWeek ?? config?.activeWeekLabel ?? null;
}

export async function getShiftRosterState(prisma: PrismaClient, now = new Date()) {
  await ensureShiftRosterConfig(prisma);
  const config = await prisma.shiftRosterConfig.findUnique({ where: { id: CONFIG_ID } });
  const activeWeekLabel = await resolveActiveRosterWeekLabel(prisma, config, now);
  const nextWeekLabel =
    config?.nextWeekLabel && config.nextWeekLabel !== activeWeekLabel
      ? config.nextWeekLabel
      : null;

  const [active, next] = await Promise.all([
    activeWeekLabel ? summarizeRosterWeek(prisma, activeWeekLabel, now) : Promise.resolve(null),
    nextWeekLabel ? summarizeRosterWeek(prisma, nextWeekLabel, now) : Promise.resolve(null),
  ]);

  return {
    activeWeekLabel,
    nextWeekLabel,
    active,
    next,
    updatedAt: config?.updatedAt.toISOString() ?? null,
  };
}

export const SHIFT_GRID_HEADERS: Record<ShiftCode, string> = {
  A: "Shift - A  (7:00 AM - 3:00 PM)",
  B: "Shift - B  (03:00 PM - 11:00 PM)",
  C: "Shift - C  (11:00 PM - 07:00 AM)",
};

export const SHIFT_SHORT_NAMES: Record<ShiftCode, string> = {
  A: "Morning",
  B: "Evening",
  C: "Night",
};

export const SHIFT_CLOCK_LABELS: Record<ShiftCode, string> = {
  A: "Shift - A (7:00 AM - 3:00 PM)",
  B: "Shift - B (3:00 PM - 11:00 PM)",
  C: "Shift - C (11:00 PM - 7:00 AM)",
};

export type RosterShiftEmployee = {
  name: string;
  employeeId: string;
  sourceNote: string | null;
};

export type RosterShiftSection = {
  bucket: RosterDesignationBucket;
  label: string;
  count: number;
  employees: RosterShiftEmployee[];
};

export type RosterShiftColumn = {
  code: ShiftCode;
  shortName: string;
  header: string;
  totalCount: number;
  sections: RosterShiftSection[];
};

export type RosterGridView = {
  weekLabel: string;
  weekTitle: string;
  weekStart: string;
  weekEnd: string;
  shifts: RosterShiftColumn[];
  currentShiftCode: ShiftCode;
};

function formatRosterWeekDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Dhaka",
  });
}

export function formatRosterWeekTitle(weekLabel: string, weekStart: Date, weekEnd: Date): string {
  return `Week ${weekLabel} (${formatRosterWeekDate(weekStart)} to ${formatRosterWeekDate(weekEnd)})`;
}

export function buildShiftColumnSections(
  employees: Array<{
    employeeId: string;
    employeeName: string;
    sourceNote: string | null;
    designation?: string | null;
  }>
): RosterShiftSection[] {
  const grouped = new Map<RosterDesignationBucket, typeof employees>();
  const sorted = [...employees].sort(compareRosterColumnEmployees);

  for (const employee of sorted) {
    const bucket = getRosterDesignationBucket(employee.designation ?? "");
    const list = grouped.get(bucket) ?? [];
    list.push(employee);
    grouped.set(bucket, list);
  }

  return ROSTER_SECTION_ORDER.map((bucket) => {
    const list = grouped.get(bucket) ?? [];
    return {
      bucket,
      label: ROSTER_SECTION_LABELS[bucket],
      count: list.length,
      employees: list.map((employee) => ({
        name: employee.employeeName,
        employeeId: employee.employeeId,
        sourceNote: employee.sourceNote,
      })),
    };
  }).filter((section) => section.count > 0);
}

export function buildShiftColumn(
  code: ShiftCode,
  employees: Array<{
    employeeId: string;
    employeeName: string;
    sourceNote: string | null;
    designation?: string | null;
  }>
): RosterShiftColumn {
  const sections = buildShiftColumnSections(employees);
  return {
    code,
    shortName: SHIFT_SHORT_NAMES[code],
    header: SHIFT_GRID_HEADERS[code],
    totalCount: employees.length,
    sections,
  };
}

/** @deprecated Kept for tests — flat row alignment across shifts */
export type RosterGridCell =
  | { kind: "employee"; name: string; employeeId: string }
  | { kind: "note"; text: string };

/** @deprecated Kept for tests */
export type RosterGridRow = [
  RosterGridCell | null,
  RosterGridCell | null,
  RosterGridCell | null,
];

export function buildShiftColumnCells(
  employees: Array<{
    employeeId: string;
    employeeName: string;
    sourceNote: string | null;
    designation?: string | null;
  }>
): RosterGridCell[] {
  const sorted = [...employees].sort(compareRosterColumnEmployees);
  const cells: RosterGridCell[] = [];
  for (const employee of sorted) {
    if (employee.sourceNote) {
      cells.push({ kind: "note", text: employee.sourceNote });
    }
    cells.push({
      kind: "employee",
      name: employee.employeeName,
      employeeId: employee.employeeId,
    });
  }
  return cells;
}

export function buildRosterGridRows(
  byShift: Record<ShiftCode, RosterGridCell[]>
): RosterGridRow[] {
  const maxLen = Math.max(byShift.A.length, byShift.B.length, byShift.C.length);
  const rows: RosterGridRow[] = [];
  for (let i = 0; i < maxLen; i++) {
    rows.push([byShift.A[i] ?? null, byShift.B[i] ?? null, byShift.C[i] ?? null]);
  }
  return rows;
}

export async function getActiveRosterGrid(
  prisma: PrismaClient,
  now = new Date()
): Promise<RosterGridView | null> {
  await ensureShiftRosterConfig(prisma);
  const config = await prisma.shiftRosterConfig.findUnique({ where: { id: CONFIG_ID } });
  const activeWeekLabel = await resolveActiveRosterWeekLabel(prisma, config, now);
  if (!activeWeekLabel) return null;

  const rows = await prisma.weeklyShiftAssignment.findMany({
    where: { weekLabel: activeWeekLabel },
    select: {
      shiftCode: true,
      employeeId: true,
      employeeName: true,
      sourceNote: true,
      weekStart: true,
      weekEnd: true,
    },
    orderBy: [{ shiftCode: "asc" }, { employeeId: "asc" }],
  });

  if (rows.length === 0) return null;

  const byShift: Record<
    ShiftCode,
    Map<
      string,
      {
        employeeId: string;
        employeeName: string;
        sourceNote: string | null;
        designation: string | null;
      }
    >
  > = {
    A: new Map(),
    B: new Map(),
    C: new Map(),
  };

  for (const row of rows) {
    const code = row.shiftCode as ShiftCode;
    if (!(code in byShift)) continue;
    if (!byShift[code].has(row.employeeId)) {
      byShift[code].set(row.employeeId, {
        employeeId: row.employeeId,
        employeeName: row.employeeName,
        sourceNote: row.sourceNote,
        designation: null,
      });
    }
  }

  const employeeIds = [
    ...new Set([...byShift.A.keys(), ...byShift.B.keys(), ...byShift.C.keys()]),
  ];
  const designations = await prisma.employee.findMany({
    where: { employeeId: { in: employeeIds } },
    select: { employeeId: true, designation: true },
  });
  const designationById = new Map(designations.map((e) => [e.employeeId, e.designation]));

  for (const shiftMap of Object.values(byShift)) {
    for (const employee of shiftMap.values()) {
      employee.designation = designationById.get(employee.employeeId) ?? null;
    }
  }

  const shifts: RosterShiftColumn[] = (["A", "B", "C"] as ShiftCode[]).map((code) =>
    buildShiftColumn(code, [...byShift[code].values()])
  );

  const first = rows[0]!;

  return {
    weekLabel: activeWeekLabel,
    weekTitle: formatRosterWeekTitle(activeWeekLabel, first.weekStart, first.weekEnd),
    weekStart: first.weekStart.toISOString(),
    weekEnd: first.weekEnd.toISOString(),
    shifts,
    currentShiftCode: shiftCodeFromHour(now.getHours()),
  };
}
