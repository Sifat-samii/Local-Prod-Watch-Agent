/**
 * Reset employee login password to "password" and ensure User.role matches designation.
 * Usage: pnpm exec dotenv -e .env.local -- tsx scripts/reset-employee-passwords.ts [employeeId...]
 * Default: reset 1379 if present, else all active employees with a User row.
 */
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { getLoginRoleForDesignation, employeeIdFromAssignmentLabel } from "../src/lib/employee-directory";

const prisma = new PrismaClient();
const DEFAULT_PASSWORD = "password";

async function resetOne(employeeId: string) {
  const employee = await prisma.employee.findUnique({ where: { employeeId } });
  if (!employee) {
    console.log(`SKIP ${employeeId}: employee not found`);
    return;
  }
  if (employee.isActive === false) {
    console.log(`SKIP ${employeeId}: inactive`);
    return;
  }

  const role = getLoginRoleForDesignation(employee.designation);
  if (!role) {
    console.log(`SKIP ${employeeId}: designation "${employee.designation}" has no login role`);
    return;
  }

  const expectedUsername = `${employee.name}_${employee.employeeId}`;
  const users = await prisma.user.findMany();
  let user =
    users.find((u) => u.username === expectedUsername) ??
    users.find((u) => employeeIdFromAssignmentLabel(u.username) === employeeId) ??
    null;

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);

  if (!user) {
    user = await prisma.user.create({
      data: { username: expectedUsername, passwordHash, role },
    });
    console.log(`CREATED user ${user.username} role=${role}`);
  } else {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, role },
    });
    console.log(`RESET ${user.username} role=${role} password=${DEFAULT_PASSWORD}`);
  }
}

async function main() {
  const ids = process.argv.slice(2).map((s) => s.trim()).filter(Boolean);
  if (ids.length > 0) {
    for (const id of ids) await resetOne(id);
  } else {
    await resetOne("1379");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
