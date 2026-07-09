-- AddForeignKey
ALTER TABLE "weekly_shift_assignments" ADD CONSTRAINT "weekly_shift_assignments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MainOrder" ADD CONSTRAINT "MainOrder_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MainOrder" ADD CONSTRAINT "MainOrder_readyToUploadById_fkey" FOREIGN KEY ("readyToUploadById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_readyToUploadById_fkey" FOREIGN KEY ("readyToUploadById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_finalQcArrangedById_fkey" FOREIGN KEY ("finalQcArrangedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderAssignedDesigner" ADD CONSTRAINT "OrderAssignedDesigner_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderAssignedQc" ADD CONSTRAINT "OrderAssignedQc_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileEvent" ADD CONSTRAINT "FileEvent_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HourlyPerformance" ADD CONSTRAINT "HourlyPerformance_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_sessions" ADD CONSTRAINT "overtime_sessions_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("employeeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_sessions" ADD CONSTRAINT "overtime_sessions_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_activities" ADD CONSTRAINT "overtime_activities_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_activities" ADD CONSTRAINT "overtime_activities_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_activities" ADD CONSTRAINT "overtime_activities_mainOrderId_fkey" FOREIGN KEY ("mainOrderId") REFERENCES "MainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Qc2ArrangeRun" ADD CONSTRAINT "Qc2ArrangeRun_mainOrderId_fkey" FOREIGN KEY ("mainOrderId") REFERENCES "MainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Qc2ArrangeRun" ADD CONSTRAINT "Qc2ArrangeRun_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Qc2RenameLog" ADD CONSTRAINT "Qc2RenameLog_mainOrderId_fkey" FOREIGN KEY ("mainOrderId") REFERENCES "MainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Qc2RenameLog" ADD CONSTRAINT "Qc2RenameLog_workflowItemId_fkey" FOREIGN KEY ("workflowItemId") REFERENCES "WorkflowItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Qc2RenameLog" ADD CONSTRAINT "Qc2RenameLog_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentWatch" ADD CONSTRAINT "AgentWatch_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessedAgentEvent" ADD CONSTRAINT "ProcessedAgentEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
