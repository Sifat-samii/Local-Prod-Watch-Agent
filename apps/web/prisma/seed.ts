import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "fs/promises";
import {
  EMPLOYEE_SEED_DATA,
  normalizeEmployeeText,
} from "../src/lib/employee-directory";
import {
  parseTargetTimesCsv,
  targetTimesCsvPath,
  upsertClientCategoryTargetTimes,
} from "../src/lib/client-target-times";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("password", 10);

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

  const users = EMPLOYEE_SEED_DATA.flatMap((employee) => {
    const normalizedDesignation = normalizeEmployeeText(employee.designation);
    const username = `${employee.name}_${employee.employeeId}`;

    if (normalizedDesignation === "shift operation manager") {
      return [{ username, role: "admin" }];
    }

    if (normalizedDesignation === "shift incharge") {
      return [{ username, role: "shift_incharge" }];
    }

    return [];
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

  for (const employee of EMPLOYEE_SEED_DATA) {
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

  console.log(
    `Seed complete: shifts, ${users.length} real users, ${compatibilityUsers.length} compatibility users, ${EMPLOYEE_SEED_DATA.length} employees, ${targetTimeCount} target time rules (password: password)`
  );
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
