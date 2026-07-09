# Phase 1 Step 2: Database & CSV Foundation

Last updated: 2026-07-07.

## Goal

Finalize the database foundation and CSV import strategy for Production Tracker without changing workflow behavior, order registration, employee assignment, client/category target-time lookup, or active workflow statuses.

## Current State Audit

### CSV files currently in the repository

| File | Contents | Current import status |
|---|---|---|
| `apps/web/prisma/data/production-department-employees.csv` | Production department employee name, ID, and designation. Current file has 148 data rows and no duplicate IDs. | Imported by `apps/web/prisma/import-employees.ts` into `Employee`; `seed.ts` also prefers this CSV when present and falls back to `EMPLOYEE_SEED_DATA`. |
| `apps/web/prisma/data/client-category-target-times.csv` | Client name, image category, target minutes per image. Current file has 269 parsed data rows and 246 normalized unique client/category keys. | Imported by `apps/web/prisma/seed.ts` into `ClientCategoryTargetTime` using upsert semantics. Duplicate normalized keys are overwritten by the later parsed row. |
| `apps/web/prisma/data/shift-details-week-28-2026.csv` | Week 28_2026 roster for 2026-07-06 through 2026-07-10 with Shift A, B, and C name/ID columns plus a shift-change note. | Imported by `apps/web/prisma/import-weekly-shifts.ts` into `WeeklyShiftAssignment`. Current local DB contains 620 assignment rows for this week. |

Employee master data still has a static fallback in `apps/web/src/lib/employee-directory.ts`, but the production employee CSV is now stored under `apps/web/prisma/data/`.

### Data currently DB-backed

| Data area | Current DB model | How data arrives | Used today by |
|---|---|---|---|
| Employees | `Employee` | Imported from `production-department-employees.csv` or seeded from static fallback data; Week 28 shift import creates roster-only missing employees with `designation: "Unknown"`. | `/api/employees`, `/api/analytics/employees`, order assignment resolution, admin employee performance, employee-ID login lookup. |
| Shift definitions | `Shift` | Seeded as Morning, Evening, Night in `seed.ts`. | `analytics.ts`, state-event shift attribution, realtime pace and reports. |
| Weekly shift roster | `WeeklyShiftAssignment` | Imported by one-off Week 28 CSV importer. | `/api/employees` exposes current/upcoming `weeklyShiftLabel`; Orders selector displays it and falls back to static helper. |
| Client/category target times | `ClientCategoryTargetTime` | Seeded from `client-category-target-times.csv`. | `/api/client-target-times`, order registration, workflow item `targetEditMinutes`, `missing_target_time` flags. |
| Order metadata | `Order` | Created through `/api/orders`. | Dashboards, workflow engine, reconciliation, analytics. |

### Data still hardcoded/static

- Employee source data now has a stored CSV import path, but the TypeScript array in `employee-directory.ts` remains as fallback seed data.
- Employee role eligibility rules are code-based designation sets in `employee-directory.ts`.
- Compatibility login users are hardcoded in `seed.ts`.
- Static weekly shift labels remain in `weekly-shift-roster.ts` as UI fallback data.
- The Week 28 shift importer has hardcoded week label, dates, timezone offset, and shift definitions.
- No Admin upload/manage UI exists yet for employees, weekly rosters, or target times.

### Existing seed/import logic

- `seed.ts`
  - Upserts three shift definitions.
  - Creates users from shift operation manager and shift incharge employees.
  - Creates compatibility admin/shift-incharge users.
  - Upserts employees from `production-department-employees.csv` when present, otherwise from `EMPLOYEE_SEED_DATA`.
  - Parses and upserts target times from CSV.
- `import-employees.ts`
  - Parses `production-department-employees.csv`.
  - Upserts employees by employee ID.
  - Ensures login users for Assistant Production Manager, Shift Operation Manager, and Shift Incharge designations.
- `client-target-times.ts`
  - Parses CSV with quoted-field support.
  - Requires `Client Name`, `Image Category`, and `Time` or `Time (Minutes/Image)`.
  - Filters invalid/blank/non-positive rows rather than returning row-level errors.
  - Upserts by normalized client/category keys.
- `import-weekly-shifts.ts`
  - Parses the Week 28 roster layout.
  - Uses explicit `+06:00` timestamps for real shift boundaries.
  - Deletes existing rows for the week and recreates them in one transaction.
  - Creates missing employees with `Unknown` designation.
  - Uses last-entry-wins by employee ID to handle the shift-change note.

### Incomplete or risky areas

- There is still no Prisma migration baseline or `prisma/migrations` directory.
- The local schema has already grown beyond the Phase 0 plan with `WeeklyShiftAssignment`, but it was applied by `db push`.
- Employee import is CSV-backed for the current production list, but there is no Admin upload/preview workflow yet.
- `Employee` lacks `active`, `department`, `source`, `importBatchId`, and deactivation metadata.
- `WeeklyShiftAssignment` stores employee name/ID snapshots but has no Prisma relation to `Employee`, no import batch table, and no approval/upload metadata.
- Shift roster import is one-off and not a generic weekly/monthly importer.
- Target-time CSV parsing silently drops invalid rows and silently resolves duplicates by final upsert value.
- `Order` has client/category metadata, but no normalized client/category keys or source IDs tying it to a master-data row.
- Static weekly fallback data can disagree with imported weekly roster data.

## Recommended Final Database Structure

### 1. Employees

Existing model:

- `Employee(id, employeeId, name, designation, createdAt, updatedAt)`
- Unique: `employeeId`
- Indexes: `name`, `designation`

Recommended additions for a later explicit migration:

- `active Boolean @default(true)`
- `department String?`
- `email String?`
- `phone String?`
- `joinedAt DateTime?`
- `leftAt DateTime?`
- `source String?`
- `lastImportedAt DateTime?`
- Optional `EmployeeImportBatch` table for upload history and row-level errors.

Required constraints/indexes:

- Keep `@@unique([employeeId])`.
- Add indexes for `[active, designation]`, `[name]`, and optionally `[designation]`.
- If email becomes authoritative, unique nullable email must be handled carefully for SQLite/PostgreSQL differences.

Validation rules:

- `employeeId` required, trimmed, numeric string unless HR source confirms alphanumeric IDs.
- `name` required after trimming.
- `designation` required and normalized against known assignment roles.
- Duplicate employee IDs in one CSV should be rejected or resolved by last row only with an explicit warning.
- Unknown designations should import but should not become assignable until mapped.

Migration needed:

- Yes, for active/source/import metadata. Not required for current MVP behavior.

Can current data import safely:

- Yes. The current production employee CSV has been imported safely into the current `Employee` table; active/inactive metadata still needs a later migration.

### 2. Shift Roster / Shift Schedule

Existing models:

- `Shift(id, name, startHour, endHour)`
- `WeeklyShiftAssignment(id, weekLabel, weekStart, weekEnd, shiftCode, shiftName, shiftStartAt, shiftEndAt, employeeId, employeeName, sourceNote, createdAt, updatedAt)`

Recommended later structure:

- Keep `Shift` for recurring shift definitions, but add stable `code` (`A`, `B`, `C`) and minute-level start/end fields if needed.
- Keep or evolve `WeeklyShiftAssignment` as the concrete schedule table.
- Add `employeeDbId String?` relation to `Employee(id)` once employee master data is stable.
- Add `rosterDate DateTime` or local date string for easier day-level queries.
- Add `timezone String @default("Asia/Dhaka")`.
- Add `sourceFileName`, `importedAt`, `importBatchId`, `importedById`, and `status` if Admin uploads are introduced.

Required constraints/indexes:

- Keep unique assignment guard equivalent to `[weekLabel, shiftStartAt, employeeId]`.
- Add or preserve indexes on `[employeeId, shiftStartAt, shiftEndAt]`, `[weekLabel, shiftCode]`.
- Add `[shiftStartAt, shiftEndAt]` for current roster lookup.
- Add `[employeeId, weekStart]` to detect duplicate weekly assignments.

Validation rules:

- Week label and date range required.
- Shift code required and must map to a known shift definition.
- Employee ID and name required for assignment rows.
- Shift start/end must use explicit timezone and allow overnight shifts.
- Reject impossible windows where end is not after start after timezone conversion.
- Detect employees assigned to more than one shift on the same local day.
- Preserve source notes, but do not infer changes from free text without a deterministic rule.

Migration needed:

- Already changed locally for `WeeklyShiftAssignment`; a real migration baseline is still needed.
- Additional relation/import-batch fields should wait for explicit confirmation.

Can current data import safely:

- Yes for Week 28 using the existing importer. Future weekly/monthly imports need a generic parser and validation report before replacing the week-specific script.

### 3. Client Category Target Average Time

Existing model:

- `ClientCategoryTargetTime(id, clientName, imageCategory, clientNameKey, imageCategoryKey, targetMinutesPerImage, createdAt, updatedAt)`
- Unique: `[clientNameKey, imageCategoryKey]`
- Indexes: `clientName`, `imageCategory`

Recommended additions for a later migration:

- `active Boolean @default(true)`
- `source String?`
- `lastImportedAt DateTime?`
- Optional `TargetTimeImportBatch` for upload audit and rejected rows.
- Optional first-class `Client` and `ImageCategory` tables if Admin management needs reuse, aliases, or reporting by normalized client/category entities.

Required constraints/indexes:

- Keep `[clientNameKey, imageCategoryKey]` unique.
- Add `[clientNameKey]` and `[imageCategoryKey]` indexes if lookup/filter volume grows.

Validation rules:

- Client and category required.
- Target minutes required, numeric, finite, and greater than zero.
- Normalize whitespace/case for keys.
- Duplicate normalized keys in one CSV should produce an import warning and a deterministic resolution policy.
- Preserve display casing from the accepted source row.

Migration needed:

- Not needed for current behavior. Needed for active/import-batch audit metadata.

Can current data import safely:

- Yes. Current seed already imports it, but should eventually report invalid rows and duplicate keys instead of silently filtering/upserting.

### 4. Order Metadata

Existing model:

- `Order(id, folderName, folderPath, clientName, imageCategory, status, avgEditMinutes, totalImageCount, registeredAt, registeredById, shiftId, readyToDeliverAt)`

Recommended additions for a later migration:

- `clientNameKey String?`
- `imageCategoryKey String?`
- Optional `targetTimeId String?` relation to `ClientCategoryTargetTime`.
- Optional immutable snapshot fields if target-time rules can change after order registration.
- Optional order source/import metadata if future order CSV imports are introduced.

Required constraints/indexes:

- Keep unique `folderPath`.
- Add index on `[clientName, imageCategory]` or normalized keys for reporting.
- Add index on `[registeredAt]` and `[status]` if dashboard query volume grows.

Validation rules:

- `folderPath` exists and is unique.
- `folderName` unique in current API behavior.
- Client and image category required.
- `avgEditMinutes` must be positive; prefer target-time match but allow explicit fallback to preserve MVP behavior.

Migration needed:

- Not required for current MVP. Needed if orders should reference master data records directly.

Can current data import safely:

- Existing orders can remain as-is. Backfilling normalized keys is safe later because keys are derived from existing text.

## CSV Import Strategy

### Employee CSV

Required columns:

- `Employee ID`
- `Name`
- `Designation`

Optional columns:

- `Active`
- `Department`
- `Email`
- `Phone`
- `Joined At`
- `Left At`

Validation:

- Trim all fields.
- Require employee ID, name, and designation.
- Normalize designation for assignment eligibility.
- Warn on unknown designation; import as non-assignable until mapped.
- Reject rows with duplicate IDs unless import mode explicitly chooses last-row-wins.

Update vs insert:

- Upsert by `employeeId`.
- Update name/designation/metadata for existing employees.
- Insert missing employees.

Active/inactive handling:

- CSV should be treated as a full roster only when an explicit `--full-sync` or Admin checkbox is used.
- In full-sync mode, employees missing from CSV become inactive, not deleted.
- In partial/import mode, missing employees are left unchanged.

### Shift Details CSV

Required columns:

- Week label or date range.
- Shift headings with shift code/name/time range.
- Repeating `Name`, `ID No` pairs for each shift.

Optional columns:

- Source note/change note.
- Department/team.
- Explicit date columns if moving to monthly roster format.

Validation:

- Week start/end must match the file label.
- Shift windows must include explicit timezone handling.
- Employee ID/name required for assignments.
- Employee must exist or be created as `Unknown` with warning, depending import mode.
- Detect same employee in multiple shifts on the same local day.
- Detect duplicate rows and empty rows.
- Preserve shift-change notes as `sourceNote`.

Mapping:

- Shift A/B/C map to concrete start/end times.
- Current MVP uses `WeeklyShiftAssignment` rows per employee per shift day.
- Overnight Shift C should store end on the next local day.

Future Admin upload:

- Upload should parse into a validation preview first.
- Admin confirms replacement of a week/month.
- Import should run in one transaction.
- Replacement should delete only the selected roster period/import batch, not all history.
- Store uploaded file name, uploaded user, import timestamp, accepted rows, rejected rows, and warnings.

### Client Category Average Time CSV

Required columns:

- `Client Name`
- `Image Category`
- `Time (Minutes/Image)` or `Time`

Optional columns:

- `Active`
- `Notes`
- `Source`

Validation:

- Client/category required.
- Time must be numeric and greater than zero.
- Normalize client/category keys by trimming, lowercasing, and collapsing whitespace.
- Report duplicates by normalized key.

Update vs insert:

- Upsert by `[clientNameKey, imageCategoryKey]`.
- Existing rows update display names and target minutes.
- Missing rows are left unchanged unless full-sync mode is explicitly selected.

Missing target-time behavior:

- Preserve current behavior: order registration can still carry a fallback average edit time, while workflow items without a matching target row receive `missing_target_time`.

## Migration Requirements

- Create a Prisma migration baseline before additional schema changes.
- The current repo still has no `prisma/migrations` directory.
- The schema currently includes `WeeklyShiftAssignment`; the local DB was updated with `db push`.
- Do not add employee active flags, import-batch tables, relation fields, or PostgreSQL changes until the baseline is agreed and backed up.

Recommended migration sequence:

1. Back up `apps/web/prisma/dev.db`.
2. Generate a baseline migration from current `schema.prisma`.
3. Verify generated SQL matches the existing schema, including `weekly_shift_assignments`.
4. Mark the baseline applied for existing DBs.
5. Use migrations for all future model additions.

## Rollback Plan

- Documentation-only changes can be reverted without DB impact.
- Parser/test-only changes can be reverted without data migration.
- For target-time seed/import mistakes, rerun seed after restoring the CSV or restore from DB backup.
- For weekly roster import mistakes, rerun the importer with the known-good CSV for the same week, because it replaces rows by `weekLabel`.
- Before any future schema migration, copy the SQLite DB and verify `prisma migrate status`.

## Testing Plan

Immediate:

- Keep `pnpm lint`, `pnpm test`, and `pnpm build` passing.
- Add parser tests for target-time CSV header aliases, quoted fields, invalid rows, and normalized duplicate detection.
- Add parser/import tests for weekly roster parsing before making it generic.

Later:

- Add import dry-run tests for employee CSV.
- Add API route tests for Admin upload preview/commit.
- Add integration tests proving order registration still resolves employees and client/category target times after CSV-backed imports.
- Add migration tests against a copied SQLite DB before PostgreSQL planning.

## Acceptance Criteria

- The repository clearly documents which data is DB-backed and which is still static.
- The final model direction for employees, rosters, target times, and order metadata is explicit.
- CSV required/optional columns and duplicate/update semantics are defined.
- No current workflow status or order-registration behavior changes.
- No major Prisma redesign or PostgreSQL migration is performed in this step.
- Validation commands pass.
