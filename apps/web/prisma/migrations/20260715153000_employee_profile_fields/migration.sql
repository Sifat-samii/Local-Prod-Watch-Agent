-- AlterTable
ALTER TABLE "Employee" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Employee" ADD COLUMN "joiningDate" TIMESTAMP(3);
ALTER TABLE "Employee" ADD COLUMN "bloodGroup" TEXT;
ALTER TABLE "Employee" ADD COLUMN "contactNumber" TEXT;
ALTER TABLE "Employee" ADD COLUMN "emergencyContactNumber" TEXT;
ALTER TABLE "Employee" ADD COLUMN "emergencyContactRelation" TEXT;
ALTER TABLE "Employee" ADD COLUMN "email" TEXT;
ALTER TABLE "Employee" ADD COLUMN "dateOfBirth" TIMESTAMP(3);
ALTER TABLE "Employee" ADD COLUMN "presentAddress" TEXT;

-- CreateIndex
CREATE INDEX "Employee_isActive_idx" ON "Employee"("isActive");
