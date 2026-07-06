import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "fs/promises";
import path from "path";
import {
  EMPLOYEE_SEED_DATA,
  getLoginRoleForDesignation,
  parseEmployeeCsv,
} from "../src/lib/employee-directory";
import {
  parseTargetTimesCsv,
  targetTimesCsvPath,
  upsertClientCategoryTargetTimes,
} from "../src/lib/client-target-times";
import { syncClientsFromExistingData } from "../src/lib/clients";

const prisma = new PrismaClient();

async function loadEmployeeSeedData() {
  const csvPath = path.join(process.cwd(), "prisma", "data", "production-department-employees.csv");
  try {
    const csv = await fs.readFile(csvPath, "utf8");
    return parseEmployeeCsv(csv);
  } catch {
    return EMPLOYEE_SEED_DATA;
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
      create: employee,
      update: {
        name: employee.name,
        designation: employee.designation,
      },
    });
  }

  const targetTimesCsv = await fs.readFile(targetTimesCsvPath(), "utf8");
  const targetTimeRows = parseTargetTimesCsv(targetTimesCsv);
  const targetTimeCount = await upsertClientCategoryTargetTimes(prisma, targetTimeRows);
  const syncedClients = await syncClientsFromExistingData(prisma);

  console.log(
    `Seed complete: shifts, ${users.length} real users, ${compatibilityUsers.length} compatibility users, ${employees.length} employees, ${targetTimeCount} target time rules, ${syncedClients} clients (password: password)`
  );
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
