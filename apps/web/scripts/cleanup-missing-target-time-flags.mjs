import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const deletedFlags = await prisma.fileFlag.deleteMany({
  where: { flagType: "missing_target_time" },
});

const backfilledItems = await prisma.$executeRawUnsafe(`
  UPDATE WorkflowItem
  SET targetEditMinutes = (
    SELECT avgEditMinutes FROM "Order" WHERE "Order".id = WorkflowItem.orderId
  )
  WHERE targetEditMinutes IS NULL
    AND EXISTS (
      SELECT 1 FROM "Order" WHERE "Order".id = WorkflowItem.orderId AND avgEditMinutes IS NOT NULL
    )
`);

console.log(`Removed ${deletedFlags.count} missing_target_time flag(s)`);
console.log(`Backfilled targetEditMinutes on ${backfilledItems} workflow item(s)`);
await prisma.$disconnect();
