import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "fs/promises";
import path from "path";
import { getLoginRoleForDesignation, parseEmployeeCsv } from "../src/lib/employee-directory";

const prisma = new PrismaClient();

function csvPath(): string {
  return process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(process.cwd(), "prisma", "data", "production-department-employees.csv");
}

async function main() {
  const csv = await fs.readFile(csvPath(), "utf8");
  const employees = parseEmployeeCsv(csv);
  const passwordHash = await bcrypt.hash("password", 10);
  let loginUsers = 0;

  await prisma.$transaction(async (tx) => {
    for (const employee of employees) {
      await tx.employee.upsert({
        where: { employeeId: employee.employeeId },
        create: employee,
        update: {
          name: employee.name,
          designation: employee.designation,
        },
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
  });

  console.log(`Imported ${employees.length} employees and ensured ${loginUsers} login users.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
