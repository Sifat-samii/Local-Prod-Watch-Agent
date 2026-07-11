-- Normalize legacy roster codes to canonical Shift.id values before enforcing the relation.
UPDATE "overtime_sessions"
SET "scheduledShiftId" = CASE "scheduledShiftId"
  WHEN 'A' THEN 'morning'
  WHEN 'B' THEN 'evening'
  WHEN 'C' THEN 'night'
  ELSE "scheduledShiftId"
END
WHERE "scheduledShiftId" IN ('A', 'B', 'C');

CREATE INDEX "overtime_sessions_scheduledShiftId_idx"
  ON "overtime_sessions"("scheduledShiftId");

ALTER TABLE "overtime_sessions"
  ADD CONSTRAINT "overtime_sessions_scheduledShiftId_fkey"
  FOREIGN KEY ("scheduledShiftId") REFERENCES "Shift"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
