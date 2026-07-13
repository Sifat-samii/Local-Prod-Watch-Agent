import { PrismaClient } from "@prisma/client";
import fs from "fs/promises";
import path from "path";
import { importWeeklyShiftRoster } from "../src/lib/weekly-shift-roster-import";

const prisma = new PrismaClient();

function csvPath(): string {
  return process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(process.cwd(), "prisma", "data", "shift-details-week-29-2026.csv");
}

async function main() {
  const role = process.argv[3] === "next" ? "next" : "active";
  const csv = await fs.readFile(csvPath(), "utf8");
  const result = await importWeeklyShiftRoster(prisma, csv, {
    role,
    sourceFileName: path.basename(csvPath()),
  });

  console.log(
    `Imported ${result.employeeCount} employees and ${result.assignmentCount} shift assignments for ${result.weekLabel}.`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
