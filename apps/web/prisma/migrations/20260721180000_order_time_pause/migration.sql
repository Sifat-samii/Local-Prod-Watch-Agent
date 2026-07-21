-- AlterTable
ALTER TABLE "Order" ADD COLUMN "timeTrackingPausedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OrderTimePause" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "pausedAt" TIMESTAMP(3) NOT NULL,
    "resumedAt" TIMESTAMP(3),
    "pausedById" TEXT,
    "resumedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderTimePause_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderTimePause_orderId_idx" ON "OrderTimePause"("orderId");

-- CreateIndex
CREATE INDEX "OrderTimePause_orderId_resumedAt_idx" ON "OrderTimePause"("orderId", "resumedAt");

-- AddForeignKey
ALTER TABLE "OrderTimePause" ADD CONSTRAINT "OrderTimePause_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderTimePause" ADD CONSTRAINT "OrderTimePause_pausedById_fkey" FOREIGN KEY ("pausedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OrderTimePause" ADD CONSTRAINT "OrderTimePause_resumedById_fkey" FOREIGN KEY ("resumedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
