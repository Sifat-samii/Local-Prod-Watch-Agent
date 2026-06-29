import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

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

  const users = [
    { username: "admin 1", role: "admin" },
    { username: "admin 2", role: "admin" },
    ...Array.from({ length: 6 }, (_, i) => ({
      username: `shift incharge ${i + 1}`,
      role: "shift_incharge",
    })),
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { username: u.username },
      create: { username: u.username, passwordHash, role: u.role },
      update: { passwordHash, role: u.role },
    });
  }

  console.log("Seed complete: shifts, users (password: password)");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
