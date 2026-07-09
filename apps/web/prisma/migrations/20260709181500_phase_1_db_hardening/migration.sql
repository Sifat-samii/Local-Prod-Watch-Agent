-- CreateIndex
CREATE INDEX "AgentWatch_active_idx" ON "AgentWatch"("active");

-- CreateIndex
CREATE UNIQUE INDEX "CorrectionLog_workflowItemId_correctionNumber_key" ON "CorrectionLog"("workflowItemId", "correctionNumber");

-- CreateIndex
CREATE INDEX "FileEvent_eventType_occurredAt_idx" ON "FileEvent"("eventType", "occurredAt");

-- CreateIndex
CREATE INDEX "FileFlag_orderId_flagType_idx" ON "FileFlag"("orderId", "flagType");

-- CreateIndex
CREATE INDEX "FileFlag_flagType_createdAt_idx" ON "FileFlag"("flagType", "createdAt");

-- CreateIndex
CREATE INDEX "FileInstance_workflowItemId_folderType_idx" ON "FileInstance"("workflowItemId", "folderType");

-- CreateIndex
CREATE INDEX "FileRevertLog_workflowItemId_revertType_idx" ON "FileRevertLog"("workflowItemId", "revertType");

-- CreateIndex
CREATE INDEX "FileRevertLog_revertType_occurredAt_idx" ON "FileRevertLog"("revertType", "occurredAt");

-- CreateIndex
CREATE INDEX "MainOrder_status_registeredAt_idx" ON "MainOrder"("status", "registeredAt");

-- CreateIndex
CREATE INDEX "Order_mainOrderId_registeredAt_idx" ON "Order"("mainOrderId", "registeredAt");

-- CreateIndex
CREATE INDEX "Order_shiftId_registeredAt_idx" ON "Order"("shiftId", "registeredAt");

-- CreateIndex
CREATE INDEX "Order_status_registeredAt_idx" ON "Order"("status", "registeredAt");

-- CreateIndex
CREATE INDEX "Order_isPriority_status_idx" ON "Order"("isPriority", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OrderAssignedDesigner_orderId_designerName_key" ON "OrderAssignedDesigner"("orderId", "designerName");

-- CreateIndex
CREATE UNIQUE INDEX "OrderAssignedQc_orderId_qcName_key" ON "OrderAssignedQc"("orderId", "qcName");

-- CreateIndex
CREATE INDEX "ProcessedAgentEvent_orderId_idx" ON "ProcessedAgentEvent"("orderId");

-- CreateIndex
CREATE INDEX "Qc2ArrangeRun_mainOrderId_startedAt_idx" ON "Qc2ArrangeRun"("mainOrderId", "startedAt");

-- CreateIndex
CREATE INDEX "Qc2RenameLog_mainOrderId_createdAt_idx" ON "Qc2RenameLog"("mainOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "Qc2RenameLog_workflowItemId_idx" ON "Qc2RenameLog"("workflowItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_name_key" ON "Shift"("name");

-- CreateIndex
CREATE INDEX "WorkflowItem_status_idx" ON "WorkflowItem"("status");

-- CreateIndex
CREATE INDEX "WorkflowItem_status_designerName_idx" ON "WorkflowItem"("status", "designerName");

-- CreateIndex
CREATE INDEX "WorkflowItem_status_qcName_idx" ON "WorkflowItem"("status", "qcName");

-- CreateIndex
CREATE INDEX "WorkflowItem_inProgressAt_idx" ON "WorkflowItem"("inProgressAt");

-- CreateIndex
CREATE INDEX "WorkflowItem_needQcAt_idx" ON "WorkflowItem"("needQcAt");

-- CreateIndex
CREATE INDEX "WorkflowItem_qcInProgressAt_idx" ON "WorkflowItem"("qcInProgressAt");

-- CreateIndex
CREATE INDEX "WorkflowItem_completedAt_idx" ON "WorkflowItem"("completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "overtime_activities_overtimeSessionId_workflowItemId_activi_key" ON "overtime_activities"("overtimeSessionId", "workflowItemId", "activityType", "isLive");

-- CreateIndex
CREATE INDEX "overtime_sessions_workDate_status_idx" ON "overtime_sessions"("workDate", "status");
