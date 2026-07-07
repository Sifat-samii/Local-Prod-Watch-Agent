import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const result = await prisma.$executeRawUnsafe(
  "UPDATE WorkflowItem SET inventoryRelativePath = rawRelativePath WHERE inventoryRelativePath = '' OR inventoryRelativePath IS NULL"
);

console.log(`Backfilled ${result} workflow item(s)`);
await prisma.$disconnect();
