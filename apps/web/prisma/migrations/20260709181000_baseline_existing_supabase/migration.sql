-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "public"."AgentHeartbeat" (
    "agentId" TEXT NOT NULL,
    "hostname" TEXT,
    "version" TEXT,
    "profile" TEXT,
    "startedAt" TIMESTAMP(3),
    "watchedOrderCount" INTEGER NOT NULL DEFAULT 0,
    "queueDepth" INTEGER NOT NULL DEFAULT 0,
    "deadLetterCount" INTEGER NOT NULL DEFAULT 0,
    "lastSuccessfulIngestAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentHeartbeat_pkey" PRIMARY KEY ("agentId")
);

-- CreateTable
CREATE TABLE "public"."AgentWatch" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "folderPath" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentWatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Client" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "code" TEXT,
    "contactPerson" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."CorrectionLog" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "fileName" TEXT NOT NULL,
    "baseName" TEXT NOT NULL,
    "correctionNumber" INTEGER NOT NULL,
    "designerName" TEXT,
    "qcName" TEXT,
    "filePath" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reclaimedByDesigner" TEXT,
    "reclaimedAt" TIMESTAMP(3),
    "correctionDurationSeconds" INTEGER,

    CONSTRAINT "CorrectionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Employee" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."FileEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "shiftId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fromPath" TEXT,
    "toPath" TEXT,
    "metadata" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."FileFlag" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "flagType" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "fileName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."FileInstance" (
    "id" TEXT NOT NULL,
    "workflowItemId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "relativePath" TEXT NOT NULL,
    "folderType" TEXT NOT NULL,
    "statusAtDetect" TEXT NOT NULL,
    "designerName" TEXT,
    "qcName" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileInstance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."FileRevertLog" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "fileName" TEXT NOT NULL,
    "baseName" TEXT NOT NULL,
    "revertedByDesigner" TEXT,
    "previousStatus" TEXT NOT NULL,
    "revertType" TEXT NOT NULL DEFAULT 'designer',
    "filePath" TEXT NOT NULL,
    "fromPath" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reclaimedBy" TEXT,
    "reclaimedAt" TIMESTAMP(3),
    "revertDurationSeconds" INTEGER,
    "reviewed" BOOLEAN NOT NULL DEFAULT false,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "FileRevertLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."HourlyPerformance" (
    "id" TEXT NOT NULL,
    "orderId" TEXT,
    "shiftId" TEXT NOT NULL,
    "designerName" TEXT NOT NULL,
    "hourStart" TIMESTAMP(3) NOT NULL,
    "filesCompleted" INTEGER NOT NULL DEFAULT 0,
    "totalAvgMinutes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalInProgressMin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "complexEditExcused" BOOLEAN NOT NULL DEFAULT false,
    "fileDetails" TEXT,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HourlyPerformance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."MainOrder" (
    "id" TEXT NOT NULL,
    "mainFolderName" TEXT NOT NULL,
    "mainFolderPath" TEXT NOT NULL,
    "clientName" TEXT,
    "finalDoneRootPath" TEXT,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registeredById" TEXT,
    "readyToUploadAt" TIMESTAMP(3),
    "readyToUploadById" TEXT,
    "deliveryTreeJson" TEXT,
    "deliveryTreeCapturedAt" TIMESTAMP(3),

    CONSTRAINT "MainOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Order" (
    "id" TEXT NOT NULL,
    "folderName" TEXT NOT NULL,
    "folderPath" TEXT NOT NULL,
    "clientName" TEXT,
    "imageCategory" TEXT,
    "orderCategoryName" TEXT,
    "isPriority" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "avgEditMinutes" DOUBLE PRECISION NOT NULL,
    "productionMinutesPerImage" DOUBLE PRECISION,
    "qcMinutesPerImage" DOUBLE PRECISION,
    "totalImageCount" INTEGER NOT NULL DEFAULT 0,
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registeredById" TEXT,
    "shiftId" TEXT,
    "mainOrderId" TEXT,
    "readyToDeliverAt" TIMESTAMP(3),
    "finalDonePath" TEXT,
    "readyToUploadAt" TIMESTAMP(3),
    "readyToUploadById" TEXT,
    "finalQcArrangedAt" TIMESTAMP(3),
    "finalQcArrangedById" TEXT,
    "deliveryFolderMapJson" TEXT,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."OrderAssignedDesigner" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "designerName" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderAssignedDesigner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."OrderAssignedQc" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "qcName" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderAssignedQc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."OrderDiscoveredDesigner" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "folderName" TEXT NOT NULL,
    "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderDiscoveredDesigner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProcessedAgentEvent" (
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "orderId" TEXT,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessedAgentEvent_pkey" PRIMARY KEY ("eventId")
);

-- CreateTable
CREATE TABLE "public"."Qc2ArrangeRun" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "mainOrderId" TEXT,
    "triggeredById" TEXT,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "movedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "detailsJson" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Qc2ArrangeRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Qc2RenameLog" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "mainOrderId" TEXT,
    "workflowItemId" TEXT,
    "triggeredById" TEXT,
    "fromRelativePath" TEXT NOT NULL,
    "toRelativePath" TEXT NOT NULL,
    "fromFileName" TEXT NOT NULL,
    "toFileName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Qc2RenameLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Shift" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startHour" INTEGER NOT NULL,
    "endHour" INTEGER NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."WorkflowFolder" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "folderName" TEXT NOT NULL,
    "folderType" TEXT NOT NULL,
    "employeeName" TEXT,
    "relativePath" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."WorkflowItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "baseName" TEXT NOT NULL,
    "inventoryRelativePath" TEXT NOT NULL DEFAULT '',
    "rawFileName" TEXT NOT NULL,
    "rawRelativePath" TEXT NOT NULL,
    "extension" TEXT NOT NULL,
    "imageCategory" TEXT,
    "targetEditMinutes" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'not_started',
    "designerName" TEXT,
    "qcName" TEXT,
    "claimedAt" TIMESTAMP(3),
    "inProgressAt" TIMESTAMP(3),
    "needQcAt" TIMESTAMP(3),
    "inQcAt" TIMESTAMP(3),
    "qcInProgressAt" TIMESTAMP(3),
    "correctionInProgressAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "editDurationSeconds" INTEGER,
    "qcDurationSeconds" INTEGER,
    "durationInferred" BOOLEAN NOT NULL DEFAULT false,
    "needQcFileName" TEXT,
    "completedFileName" TEXT,
    "hasFinalQc" BOOLEAN NOT NULL DEFAULT false,
    "finalQcAt" TIMESTAMP(3),
    "finalQcFileName" TEXT,
    "finalQcRelativePath" TEXT,
    "deliveryFileName" TEXT,
    "isReverted" BOOLEAN NOT NULL DEFAULT false,
    "hasWrongFolderStatus" BOOLEAN NOT NULL DEFAULT false,
    "wrongFolderDetails" TEXT,
    "wrongFolderAt" TIMESTAMP(3),
    "localWorkPath" TEXT,
    "openedByProcess" TEXT,
    "workstationName" TEXT,
    "windowsUsername" TEXT,

    CONSTRAINT "WorkflowItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."client_category_target_times" (
    "id" TEXT NOT NULL,
    "clientId" TEXT,
    "client_name" TEXT NOT NULL,
    "image_category" TEXT NOT NULL,
    "client_name_key" TEXT NOT NULL,
    "image_category_key" TEXT NOT NULL,
    "target_minutes_per_image" DOUBLE PRECISION NOT NULL,
    "production_minutes_per_image" DOUBLE PRECISION,
    "qc_minutes_per_image" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_category_target_times_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."overtime_activities" (
    "id" TEXT NOT NULL,
    "overtimeSessionId" TEXT NOT NULL,
    "workflowItemId" TEXT,
    "orderId" TEXT NOT NULL,
    "mainOrderId" TEXT,
    "activityType" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "fileName" TEXT,
    "orderFolderName" TEXT,
    "isLive" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "overtime_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."overtime_sessions" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "workDate" TEXT NOT NULL,
    "scheduledShiftId" TEXT,
    "scheduledStartAt" TIMESTAMP(3) NOT NULL,
    "scheduledEndAt" TIMESTAMP(3) NOT NULL,
    "overtimeStartedAt" TIMESTAMP(3) NOT NULL,
    "overtimeEndedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',
    "startMode" TEXT NOT NULL DEFAULT 'auto',
    "totalProductionSeconds" INTEGER NOT NULL DEFAULT 0,
    "totalQcSeconds" INTEGER NOT NULL DEFAULT 0,
    "totalOvertimeSeconds" INTEGER NOT NULL DEFAULT 0,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "overtime_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."shift_roster_config" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "activeWeekLabel" TEXT,
    "nextWeekLabel" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_roster_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."weekly_shift_assignments" (
    "id" TEXT NOT NULL,
    "weekLabel" TEXT NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "weekEnd" TIMESTAMP(3) NOT NULL,
    "shiftCode" TEXT NOT NULL,
    "shiftName" TEXT NOT NULL,
    "shiftStartAt" TIMESTAMP(3) NOT NULL,
    "shiftEndAt" TIMESTAMP(3) NOT NULL,
    "employeeId" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "sourceNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "weekly_shift_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentHeartbeat_updatedAt_idx" ON "public"."AgentHeartbeat"("updatedAt" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "AgentWatch_orderId_key" ON "public"."AgentWatch"("orderId" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "Client_nameKey_key" ON "public"."Client"("nameKey" ASC);

-- CreateIndex
CREATE INDEX "Client_name_idx" ON "public"."Client"("name" ASC);

-- CreateIndex
CREATE INDEX "Client_status_idx" ON "public"."Client"("status" ASC);

-- CreateIndex
CREATE INDEX "CorrectionLog_orderId_occurredAt_idx" ON "public"."CorrectionLog"("orderId" ASC, "occurredAt" ASC);

-- CreateIndex
CREATE INDEX "CorrectionLog_workflowItemId_occurredAt_idx" ON "public"."CorrectionLog"("workflowItemId" ASC, "occurredAt" ASC);

-- CreateIndex
CREATE INDEX "Employee_designation_idx" ON "public"."Employee"("designation" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "Employee_employeeId_key" ON "public"."Employee"("employeeId" ASC);

-- CreateIndex
CREATE INDEX "Employee_name_idx" ON "public"."Employee"("name" ASC);

-- CreateIndex
CREATE INDEX "FileEvent_occurredAt_idx" ON "public"."FileEvent"("occurredAt" ASC);

-- CreateIndex
CREATE INDEX "FileEvent_orderId_occurredAt_idx" ON "public"."FileEvent"("orderId" ASC, "occurredAt" ASC);

-- CreateIndex
CREATE INDEX "FileEvent_shiftId_occurredAt_idx" ON "public"."FileEvent"("shiftId" ASC, "occurredAt" ASC);

-- CreateIndex
CREATE INDEX "FileEvent_workflowItemId_idx" ON "public"."FileEvent"("workflowItemId" ASC);

-- CreateIndex
CREATE INDEX "FileFlag_createdAt_idx" ON "public"."FileFlag"("createdAt" ASC);

-- CreateIndex
CREATE INDEX "FileFlag_orderId_idx" ON "public"."FileFlag"("orderId" ASC);

-- CreateIndex
CREATE INDEX "FileFlag_workflowItemId_idx" ON "public"."FileFlag"("workflowItemId" ASC);

-- CreateIndex
CREATE INDEX "FileInstance_workflowItemId_idx" ON "public"."FileInstance"("workflowItemId" ASC);

-- CreateIndex
CREATE INDEX "FileRevertLog_orderId_occurredAt_idx" ON "public"."FileRevertLog"("orderId" ASC, "occurredAt" ASC);

-- CreateIndex
CREATE INDEX "FileRevertLog_reviewed_idx" ON "public"."FileRevertLog"("reviewed" ASC);

-- CreateIndex
CREATE INDEX "FileRevertLog_reviewed_occurredAt_idx" ON "public"."FileRevertLog"("reviewed" ASC, "occurredAt" ASC);

-- CreateIndex
CREATE INDEX "FileRevertLog_workflowItemId_idx" ON "public"."FileRevertLog"("workflowItemId" ASC);

-- CreateIndex
CREATE INDEX "HourlyPerformance_orderId_idx" ON "public"."HourlyPerformance"("orderId" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "HourlyPerformance_shiftId_designerName_hourStart_key" ON "public"."HourlyPerformance"("shiftId" ASC, "designerName" ASC, "hourStart" ASC);

-- CreateIndex
CREATE INDEX "HourlyPerformance_shiftId_hourStart_idx" ON "public"."HourlyPerformance"("shiftId" ASC, "hourStart" ASC);

-- CreateIndex
CREATE INDEX "MainOrder_clientName_idx" ON "public"."MainOrder"("clientName" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "MainOrder_mainFolderPath_key" ON "public"."MainOrder"("mainFolderPath" ASC);

-- CreateIndex
CREATE INDEX "MainOrder_registeredAt_idx" ON "public"."MainOrder"("registeredAt" ASC);

-- CreateIndex
CREATE INDEX "MainOrder_status_idx" ON "public"."MainOrder"("status" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "Order_folderPath_key" ON "public"."Order"("folderPath" ASC);

-- CreateIndex
CREATE INDEX "Order_mainOrderId_idx" ON "public"."Order"("mainOrderId" ASC);

-- CreateIndex
CREATE INDEX "Order_registeredAt_idx" ON "public"."Order"("registeredAt" ASC);

-- CreateIndex
CREATE INDEX "Order_shiftId_idx" ON "public"."Order"("shiftId" ASC);

-- CreateIndex
CREATE INDEX "Order_status_idx" ON "public"."Order"("status" ASC);

-- CreateIndex
CREATE INDEX "OrderAssignedDesigner_orderId_idx" ON "public"."OrderAssignedDesigner"("orderId" ASC);

-- CreateIndex
CREATE INDEX "OrderAssignedQc_orderId_idx" ON "public"."OrderAssignedQc"("orderId" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "OrderDiscoveredDesigner_orderId_folderName_key" ON "public"."OrderDiscoveredDesigner"("orderId" ASC, "folderName" ASC);

-- CreateIndex
CREATE INDEX "ProcessedAgentEvent_processedAt_idx" ON "public"."ProcessedAgentEvent"("processedAt" ASC);

-- CreateIndex
CREATE INDEX "Qc2ArrangeRun_orderId_startedAt_idx" ON "public"."Qc2ArrangeRun"("orderId" ASC, "startedAt" ASC);

-- CreateIndex
CREATE INDEX "Qc2RenameLog_orderId_createdAt_idx" ON "public"."Qc2RenameLog"("orderId" ASC, "createdAt" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "public"."User"("username" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowFolder_orderId_relativePath_key" ON "public"."WorkflowFolder"("orderId" ASC, "relativePath" ASC);

-- CreateIndex
CREATE INDEX "WorkflowItem_orderId_baseName_idx" ON "public"."WorkflowItem"("orderId" ASC, "baseName" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowItem_orderId_inventoryRelativePath_key" ON "public"."WorkflowItem"("orderId" ASC, "inventoryRelativePath" ASC);

-- CreateIndex
CREATE INDEX "WorkflowItem_orderId_status_idx" ON "public"."WorkflowItem"("orderId" ASC, "status" ASC);

-- CreateIndex
CREATE INDEX "client_category_target_times_clientId_idx" ON "public"."client_category_target_times"("clientId" ASC);

-- CreateIndex
CREATE INDEX "client_category_target_times_client_name_idx" ON "public"."client_category_target_times"("client_name" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "client_category_target_times_client_name_key_image_category_key" ON "public"."client_category_target_times"("client_name_key" ASC, "image_category_key" ASC);

-- CreateIndex
CREATE INDEX "client_category_target_times_image_category_idx" ON "public"."client_category_target_times"("image_category" ASC);

-- CreateIndex
CREATE INDEX "overtime_activities_orderId_idx" ON "public"."overtime_activities"("orderId" ASC);

-- CreateIndex
CREATE INDEX "overtime_activities_overtimeSessionId_idx" ON "public"."overtime_activities"("overtimeSessionId" ASC);

-- CreateIndex
CREATE INDEX "overtime_sessions_employeeId_workDate_idx" ON "public"."overtime_sessions"("employeeId" ASC, "workDate" ASC);

-- CreateIndex
CREATE INDEX "overtime_sessions_status_idx" ON "public"."overtime_sessions"("status" ASC);

-- CreateIndex
CREATE INDEX "overtime_sessions_workDate_idx" ON "public"."overtime_sessions"("workDate" ASC);

-- CreateIndex
CREATE INDEX "weekly_shift_assignments_employeeId_shiftStartAt_shiftEndAt_idx" ON "public"."weekly_shift_assignments"("employeeId" ASC, "shiftStartAt" ASC, "shiftEndAt" ASC);

-- CreateIndex
CREATE INDEX "weekly_shift_assignments_weekLabel_shiftCode_idx" ON "public"."weekly_shift_assignments"("weekLabel" ASC, "shiftCode" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "weekly_shift_assignments_weekLabel_shiftStartAt_employeeId_key" ON "public"."weekly_shift_assignments"("weekLabel" ASC, "shiftStartAt" ASC, "employeeId" ASC);

-- AddForeignKey
ALTER TABLE "public"."CorrectionLog" ADD CONSTRAINT "CorrectionLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."CorrectionLog" ADD CONSTRAINT "CorrectionLog_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "public"."WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FileEvent" ADD CONSTRAINT "FileEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FileEvent" ADD CONSTRAINT "FileEvent_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "public"."WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FileFlag" ADD CONSTRAINT "FileFlag_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FileFlag" ADD CONSTRAINT "FileFlag_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "public"."WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FileInstance" ADD CONSTRAINT "FileInstance_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "public"."WorkflowItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FileRevertLog" ADD CONSTRAINT "FileRevertLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."FileRevertLog" ADD CONSTRAINT "FileRevertLog_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "public"."WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."HourlyPerformance" ADD CONSTRAINT "HourlyPerformance_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Order" ADD CONSTRAINT "Order_mainOrderId_fkey" FOREIGN KEY ("mainOrderId") REFERENCES "public"."MainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Order" ADD CONSTRAINT "Order_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "public"."Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrderAssignedDesigner" ADD CONSTRAINT "OrderAssignedDesigner_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrderAssignedQc" ADD CONSTRAINT "OrderAssignedQc_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrderDiscoveredDesigner" ADD CONSTRAINT "OrderDiscoveredDesigner_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Qc2ArrangeRun" ADD CONSTRAINT "Qc2ArrangeRun_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Qc2RenameLog" ADD CONSTRAINT "Qc2RenameLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WorkflowFolder" ADD CONSTRAINT "WorkflowFolder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WorkflowItem" ADD CONSTRAINT "WorkflowItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "public"."Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."client_category_target_times" ADD CONSTRAINT "client_category_target_times_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "public"."Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."overtime_activities" ADD CONSTRAINT "overtime_activities_overtimeSessionId_fkey" FOREIGN KEY ("overtimeSessionId") REFERENCES "public"."overtime_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
