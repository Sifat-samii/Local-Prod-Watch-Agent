import { PrismaClient } from "@prisma/client";
import fs from "fs/promises";
import path from "path";

const prisma = new PrismaClient();

const WEEK_LABEL = "Week 28_2026";
const WEEK_START = "2026-07-06T00:00:00+06:00";
const WEEK_END = "2026-07-10T23:59:59.999+06:00";
const WEEK_DATES = ["2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10"];
const TZ_OFFSET = "+06:00";

type ShiftCode = "A" | "B" | "C";

type RosterEmployee = {
  employeeId: string;
  employeeName: string;
  shiftCode: ShiftCode;
  sourceNote?: string;
};

const SHIFT_DEFS: Record<ShiftCode, { name: string; start: string; end: string; endDayOffset: number }> = {
  A: { name: "Shift - A", start: "07:00:00", end: "15:00:00", endDayOffset: 0 },
  B: { name: "Shift - B", start: "15:00:00", end: "23:00:00", endDayOffset: 0 },
  C: { name: "Shift - C", start: "23:00:00", end: "07:00:00", endDayOffset: 1 },
};

function csvPath(): string {
  return process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(process.cwd(), "prisma", "data", "shift-details-week-28-2026.csv");
}

function normalizeCell(value: string | undefined): string {
  return (value ?? "").trim();
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

function dateTime(date: string, time: string): Date {
  return new Date(`${date}T${time}${TZ_OFFSET}`);
}

function parseRoster(csv: string): RosterEmployee[] {
  const rows = csv
    .split(/\r?\n/)
    .map((line) => line.split(",").map(normalizeCell))
    .filter((row) => row.some(Boolean));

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

async function main() {
  const csv = await fs.readFile(csvPath(), "utf8");
  const roster = parseRoster(csv);

  await prisma.$transaction(async (tx) => {
    await tx.weeklyShiftAssignment.deleteMany({ where: { weekLabel: WEEK_LABEL } });

    for (const employee of roster) {
      const existingEmployee = await tx.employee.findUnique({
        where: { employeeId: employee.employeeId },
        select: { id: true },
      });
      if (!existingEmployee) {
        await tx.employee.create({
          data: {
            employeeId: employee.employeeId,
            name: employee.employeeName,
            designation: "Unknown",
          },
        });
      }

      const shift = SHIFT_DEFS[employee.shiftCode];
      for (const day of WEEK_DATES) {
        const endDate = addDays(day, shift.endDayOffset);
        await tx.weeklyShiftAssignment.create({
          data: {
            weekLabel: WEEK_LABEL,
            weekStart: new Date(WEEK_START),
            weekEnd: new Date(WEEK_END),
            shiftCode: employee.shiftCode,
            shiftName: shift.name,
            shiftStartAt: dateTime(day, shift.start),
            shiftEndAt: dateTime(endDate, shift.end),
            employeeId: employee.employeeId,
            employeeName: employee.employeeName,
            sourceNote: employee.sourceNote,
          },
        });
      }
    }
  });

  console.log(
    `Imported ${roster.length} employees and ${roster.length * WEEK_DATES.length} shift assignments for ${WEEK_LABEL}.`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
