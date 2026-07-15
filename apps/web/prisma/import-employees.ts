import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "fs/promises";
import path from "path";
import {
  LOGIN_ADMIN_EMPLOYEES,
  getLoginRoleForDesignation,
  parseEmployeeCsv,
  toEmployeeUpsertData,
} from "../src/lib/employee-directory";

const prisma = new PrismaClient();

function csvPath(): string {
  return process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(process.cwd(), "prisma", "data", "production-department-employees.csv");
}

async function main() {
  const csv = await fs.readFile(csvPath(), "utf8");
  const fromCsv = parseEmployeeCsv(csv);
  const byId = new Map(fromCsv.map((employee) => [employee.employeeId, employee]));
  for (const employee of LOGIN_ADMIN_EMPLOYEES) {
    byId.set(employee.employeeId, { ...employee, isActive: true });
  }
  const employees = [...byId.values()];
  const passwordHash = await bcrypt.hash("password", 10);
  let loginUsers = 0;

  await prisma.$transaction(async (tx) => {
    for (const employee of employees) {
      const data = toEmployeeUpsertData(employee);
      await tx.employee.upsert({
        where: { employeeId: employee.employeeId },
        create: { employeeId: employee.employeeId, ...data },
        update: data,
      });

      const role = getLoginRoleForDesignation(employee.designation);
      if (!role) continue;

      await tx.user.upsert({
        where: { username: `${employee.name}_${employee.employeeId}` },
        create: {
          username: `${employee.name}_${employee.employeeId}`,
          passwordHash,
          role,
        },
        update: {
          role,
        },
      });
      loginUsers++;
    }

    await tx.employee.updateMany({
      where: { employeeId: { notIn: employees.map((employee) => employee.employeeId) } },
      data: { isActive: false },
    });
  });

  console.log(`Imported ${employees.length} active employees and ensured ${loginUsers} login users.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
