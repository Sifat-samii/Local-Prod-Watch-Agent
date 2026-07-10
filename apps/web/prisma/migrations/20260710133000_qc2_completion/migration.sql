-- AlterTable
ALTER TABLE "Order" ADD COLUMN "finalQcCompletedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "finalQcCompletedById" TEXT;

-- AlterTable
ALTER TABLE "WorkflowItem" ADD COLUMN "finalQcCompletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Order_finalQcCompletedAt_idx" ON "Order"("finalQcCompletedAt");

-- CreateIndex
CREATE INDEX "WorkflowItem_finalQcCompletedAt_idx" ON "WorkflowItem"("finalQcCompletedAt");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_finalQcCompletedById_fkey" FOREIGN KEY ("finalQcCompletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
