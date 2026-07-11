-- Foreign-key indexes keep joins and referential actions predictable as history grows.
CREATE INDEX "MainOrder_registeredById_idx" ON "MainOrder"("registeredById");
CREATE INDEX "MainOrder_readyToUploadById_idx" ON "MainOrder"("readyToUploadById");
CREATE INDEX "Order_registeredById_idx" ON "Order"("registeredById");
CREATE INDEX "Order_readyToUploadById_idx" ON "Order"("readyToUploadById");
CREATE INDEX "Order_finalQcArrangedById_idx" ON "Order"("finalQcArrangedById");
CREATE INDEX "Order_finalQcCompletedById_idx" ON "Order"("finalQcCompletedById");
CREATE INDEX "OrderAssignedDesigner_shiftId_idx" ON "OrderAssignedDesigner"("shiftId");
CREATE INDEX "OrderAssignedQc_shiftId_idx" ON "OrderAssignedQc"("shiftId");
CREATE INDEX "overtime_sessions_approvedById_idx" ON "overtime_sessions"("approvedById");
CREATE INDEX "overtime_activities_mainOrderId_idx" ON "overtime_activities"("mainOrderId");
CREATE INDEX "overtime_activities_workflowItemId_idx" ON "overtime_activities"("workflowItemId");
CREATE INDEX "Qc2ArrangeRun_triggeredById_idx" ON "Qc2ArrangeRun"("triggeredById");
CREATE INDEX "Qc2RenameLog_triggeredById_idx" ON "Qc2RenameLog"("triggeredById");

-- Range-query indexes used by shift dashboards and performance reports.
CREATE INDEX "WorkflowItem_finalQcAt_idx" ON "WorkflowItem"("finalQcAt");
CREATE INDEX "FileRevertLog_occurredAt_idx" ON "FileRevertLog"("occurredAt");
CREATE INDEX "CorrectionLog_occurredAt_idx" ON "CorrectionLog"("occurredAt");
CREATE INDEX "weekly_shift_assignments_shiftCode_shiftStartAt_shiftEndAt_idx"
  ON "weekly_shift_assignments"("shiftCode", "shiftStartAt", "shiftEndAt");
