import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "fs/promises";
import path from "path";
import {
  EMPLOYEE_SEED_DATA,
  LOGIN_ADMIN_EMPLOYEES,
  getLoginRoleForDesignation,
  parseEmployeeCsv,
  toEmployeeUpsertData,
} from "../src/lib/employee-directory";
import {
  parseTargetTimesCsv,
  targetTimesCsvPath,
  upsertClientCategoryTargetTimes,
} from "../src/lib/client-target-times";
import { syncClientsFromExistingData } from "../src/lib/clients";
import { importWeeklyShiftRoster } from "../src/lib/weekly-shift-roster-import";

const prisma = new PrismaClient();

async function seedWeeklyShiftRoster() {
  const csvPath = path.join(process.cwd(), "prisma", "data", "shift-details-week-30-2026.csv");
  try {
    const csv = await fs.readFile(csvPath, "utf8");
    const result = await importWeeklyShiftRoster(prisma, csv, {
      role: "active",
      sourceFileName: "shift-details-week-30-2026.csv",
    });
    return result;
  } catch (error) {
    console.warn("Weekly shift roster seed skipped:", error);
    return null;
  }
}

async function loadEmployeeSeedData() {
  const csvPath = path.join(process.cwd(), "prisma", "data", "production-department-employees.csv");
  try {
    const csv = await fs.readFile(csvPath, "utf8");
    const fromCsv = parseEmployeeCsv(csv);
    const byId = new Map(fromCsv.map((employee) => [employee.employeeId, employee]));
    for (const employee of LOGIN_ADMIN_EMPLOYEES) {
      byId.set(employee.employeeId, employee);
    }
    return [...byId.values()];
  } catch {
    const byId = new Map(EMPLOYEE_SEED_DATA.map((employee) => [employee.employeeId, employee]));
    for (const employee of LOGIN_ADMIN_EMPLOYEES) {
      byId.set(employee.employeeId, employee);
    }
    return [...byId.values()];
  }
}

async function main() {
  const passwordHash = await bcrypt.hash("password", 10);
  const employees = await loadEmployeeSeedData();

  const shifts = [
    { name: "Morning", startHour: 7, endHour: 15 },
    { name: "Evening", startHour: 15, endHour: 23 },
    { name: "Night", startHour: 23, endHour: 7 },
  ];

  for (const s of shifts) {
    await prisma.shift.upsert({
      where: { id: s.name.toLowerCase() },
      create: { id: s.name.toLowerCase(), ...s },
      update: s,
    });
  }

  const users = employees.flatMap((employee) => {
    const username = `${employee.name}_${employee.employeeId}`;
    const role = getLoginRoleForDesignation(employee.designation);

    return role ? [{ username, role }] : [];
  });

  const compatibilityUsers = [
    ...[1, 2].flatMap((n) => [
      { username: `Admin ${n}`, role: "admin" },
      { username: `admin ${n}`, role: "admin" },
    ]),
    ...Array.from({ length: 6 }, (_, i) => i + 1).flatMap((n) => [
      { username: `Shift Incharge ${n}`, role: "shift_incharge" },
      { username: `shift incharge ${n}`, role: "shift_incharge" },
    ]),
  ];

  const allUsers = [...users, ...compatibilityUsers];

  for (const u of allUsers) {
    await prisma.user.upsert({
      where: { username: u.username },
      create: { username: u.username, passwordHash, role: u.role },
      update: { passwordHash, role: u.role },
    });
  }

  for (const employee of employees) {
    await prisma.employee.upsert({
      where: { employeeId: employee.employeeId },
      create: { employeeId: employee.employeeId, ...toEmployeeUpsertData(employee) },
      update: toEmployeeUpsertData(employee),
    });
  }

  const activeIds = employees.map((employee) => employee.employeeId);
  await prisma.employee.updateMany({
    where: { employeeId: { notIn: activeIds } },
    data: { isActive: false },
  });

  const targetTimesCsv = await fs.readFile(targetTimesCsvPath(), "utf8");
  const targetTimeRows = parseTargetTimesCsv(targetTimesCsv);
  const targetTimeCount = await upsertClientCategoryTargetTimes(prisma, targetTimeRows);
  const syncedClients = await syncClientsFromExistingData(prisma);
  const roster = await seedWeeklyShiftRoster();

  console.log(
    `Seed complete: shifts, ${users.length} real users, ${compatibilityUsers.length} compatibility users, ${employees.length} employees, ${targetTimeCount} target time rules, ${syncedClients} clients${
      roster ? `, roster ${roster.weekLabel} (${roster.employeeCount} employees)` : ""
    } (password: password)`
  );
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
