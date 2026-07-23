export type EmployeeRecord = {
  name: string;
  employeeId: string;
  designation: string;
  isActive?: boolean;
  joiningDate?: Date | null;
  bloodGroup?: string | null;
  contactNumber?: string | null;
  emergencyContactNumber?: string | null;
  emergencyContactRelation?: string | null;
  email?: string | null;
  dateOfBirth?: Date | null;
  presentAddress?: string | null;
};

export type AssignmentRole = "designer" | "qc";
export type EmployeeLoginRole = "admin" | "shift_incharge" | "employee" | "accounts";

export const LOGIN_ADMIN_EMPLOYEES: EmployeeRecord[] = [
  { name: "Sifat Sami", employeeId: "2061", designation: "Project Coordinator" },
  { name: "Superadmin", employeeId: "1238", designation: "Boss" },
];

export const EMPLOYEE_SEED_DATA: EmployeeRecord[] = [
  { name: "Sakil Khan", employeeId: "1003", designation: "Shift Operation Manager" },
  { name: "Md. Robin Mollah", employeeId: "1015", designation: "Team Leader" },
  { name: "Raju Ahmed", employeeId: "1028", designation: "Shift Operation Manager" },
  { name: "Md. Mizanur Rahman Riyad", employeeId: "1032", designation: "Shift Incharge" },
  { name: "Md. Shawon Khan", employeeId: "1036", designation: "QC" },
  { name: "Jobair Ahmed", employeeId: "1056", designation: "Shift Incharge" },
  { name: "Md. Saydul Islam", employeeId: "1060", designation: "QC" },
  { name: "Fathul Ahmed Rakib", employeeId: "1074", designation: "Assistant Production Manager" },
  { name: "Md. Biplob Wased", employeeId: "1075", designation: "QC" },
  { name: "Biplob Sarkar", employeeId: "1076", designation: "QC" },
  { name: "Md. Imran Shikdar Niloy", employeeId: "1086", designation: "Shift Incharge" },
  { name: "Md. Al-Aminor Rahman", employeeId: "1098", designation: "QC" },
  { name: "Md. Hasanur Hahman", employeeId: "1127", designation: "Sr. Graphic Designer" },
  { name: "Md. Nur Alam Mia", employeeId: "1142", designation: "QC" },
  { name: "Md. Mostakim", employeeId: "1148", designation: "QC" },
  { name: "Md. Rashidul Hoque", employeeId: "1159", designation: "Graphic Designer" },
  { name: "Md. Rajib Hawlader", employeeId: "1173", designation: "Graphic Designer" },
  { name: "Omi Howlader", employeeId: "1175", designation: "Sr. Graphic Designer" },
  { name: "Md. Easin Mia", employeeId: "1186", designation: "QC" },
  { name: "Md. Abul Basar", employeeId: "1189", designation: "QC" },
  { name: "Astik Mondol", employeeId: "1190", designation: "Graphic Designer" },
  { name: "Sakibul Islam Maruf", employeeId: "1191", designation: "Production Trainer" },
  { name: "Nazmul Hossen", employeeId: "1196", designation: "Sr. Graphic Designer" },
  { name: "Arifur Rashid", employeeId: "1198", designation: "Team Leader" },
  { name: "Md. Sohag Sikder", employeeId: "1215", designation: "QC" },
  { name: "Md. Sohag", employeeId: "1216", designation: "QC" },
  { name: "Md. Abu Bakor Siddik (Sabbir)", employeeId: "1220", designation: "Team Leader" },
  { name: "Md. Fakhrul Islam", employeeId: "1224", designation: "Sr. Graphic Designer" },
  { name: "Md. Zahangir Alam", employeeId: "1226", designation: "Sr. Graphic Designer" },
  { name: "Md. Kamrul Islam", employeeId: "1229", designation: "Graphic Designer" },
  { name: "Gobindo Kabiraj", employeeId: "1235", designation: "QC" },
  { name: "Sabbir Hossan Forhad", employeeId: "1236", designation: "QC" },
  { name: "Mohammad Ramzan Hossain", employeeId: "1239", designation: "Graphic Designer" },
  { name: "Md. Riaz Uddin", employeeId: "1249", designation: "Sr. Graphic Designer" },
  { name: "S.M Himel", employeeId: "1264", designation: "Sr. Graphic Designer" },
  { name: "Redoy Mia", employeeId: "1266", designation: "Sr. Graphic Designer" },
  { name: "Md. Masud Rana (Anik)", employeeId: "1267", designation: "Sr. Graphic Designer" },
  { name: "Md. Manik", employeeId: "1272", designation: "Graphic Designer" },
  { name: "Md. Jahirul", employeeId: "1275", designation: "Sr. Graphic Designer" },
  { name: "Hasan Mia", employeeId: "1278", designation: "Sr. Graphic Designer" },
  { name: "Abdul Aziz", employeeId: "1279", designation: "Sr. Graphic Designer" },
  { name: "Md. Rajib Dhaly", employeeId: "1281", designation: "Graphic Designer" },
  { name: "Mahfus Sorder", employeeId: "1283", designation: "Sr. Graphic Designer" },
  { name: "Shahinur Rahman", employeeId: "1284", designation: "Graphic Designer" },
  { name: "Sayed Shair Hossain (Pappu)", employeeId: "1288", designation: "Team Leader" },
  { name: "Md. Nayem Islam", employeeId: "1293", designation: "Graphic Designer" },
  { name: "Md. Kawsar Mia", employeeId: "1302", designation: "Jr. Graphic Designer" },
  { name: "Md. Al-Amin", employeeId: "1306", designation: "Graphic Designer" },
  { name: "Md. Nazmul Islam", employeeId: "1309", designation: "Graphic Designer" },
  { name: "Arif Hossain Munna", employeeId: "1315", designation: "Jr. Graphic Designer" },
  { name: "Md. Shazidur Rahman Emon", employeeId: "1316", designation: "Jr. Graphic Designer" },
  { name: "Tahsinur Rahman Tahsin", employeeId: "1317", designation: "Jr. Graphic Designer" },
  { name: "Md. Morshedul Islam", employeeId: "1319", designation: "Sr. Graphic Designer" },
  { name: "Shafdat Hossain", employeeId: "1325", designation: "Sr. Graphic Designer" },
  { name: "Md. Abdullah-Al-Mamum", employeeId: "1326", designation: "QC" },
  { name: "Hridoy Chandra Das", employeeId: "1331", designation: "Jr. Graphic Designer" },
  { name: "Md. Mehedi Hasan Shaon", employeeId: "1338", designation: "Graphic Designer" },
  { name: "Md. Hasib Howlader", employeeId: "1341", designation: "Graphic Designer" },
  { name: "Md. Asaduzzaman", employeeId: "1345", designation: "Sr. Graphic Designer" },
  { name: "Diman", employeeId: "1346", designation: "Graphic Designer" },
  { name: "Md. Saharia Sikder", employeeId: "1347", designation: "Graphic Designer" },
  { name: "Emon Kabiraj", employeeId: "1349", designation: "Jr. Graphic Designer" },
  { name: "Al Hasan Riaz", employeeId: "1351", designation: "Sr. Graphic Designer" },
  { name: "Md. Tuhin", employeeId: "1352", designation: "Graphic Designer" },
  { name: "Md. Mehedi Hasan Shuvo", employeeId: "1356", designation: "Graphic Designer" },
  { name: "Md. Ruman Mia", employeeId: "1362", designation: "Graphic Designer" },
  { name: "Maksoda Akter", employeeId: "1365", designation: "Graphic Designer" },
  { name: "Miraz Hossain", employeeId: "1368", designation: "Jr. Graphic Designer" },
  { name: "Md. Tanvir Hossain", employeeId: "1369", designation: "Team Leader" },
  { name: "Mir Sydur Rahman", employeeId: "1374", designation: "QC" },
  { name: "Mijanur Shikder", employeeId: "1376", designation: "Graphic Designer" },
  { name: "Md. Jibon Hossen", employeeId: "1377", designation: "Graphic Designer" },
  { name: "Md. Sourov", employeeId: "1378", designation: "Graphic Designer" },
  { name: "Md. Sakim Shah", employeeId: "1379", designation: "Graphic Designer" },
  { name: "Md. Jahirul Islam", employeeId: "1381", designation: "QC" },
  { name: "Md. Rofiqul Islam", employeeId: "1384", designation: "Graphic Designer" },
  { name: "Md. Rahad Khan", employeeId: "1388", designation: "Graphic Designer" },
  { name: "Md. Pervej Sarder", employeeId: "1389", designation: "Graphic Designer" },
  { name: "SK. Md. Suzan", employeeId: "1391", designation: "Graphic Designer" },
  { name: "Ismail Hossain", employeeId: "1396", designation: "Sr. Graphic Designer" },
  { name: "Md. Redoun", employeeId: "1398", designation: "Jr. Graphic Designer" },
  { name: "Md. Rasel Mia", employeeId: "1399", designation: "Jr. Graphic Designer" },
  { name: "Sadek Hosen", employeeId: "1402", designation: "Jr. Graphic Designer" },
  { name: "Mst. Ripa Akther", employeeId: "1406", designation: "Jr. Graphic Designer" },
  { name: "Tajbi Gaffar", employeeId: "1407", designation: "Jr. Graphic Designer" },
  { name: "Rakibul Islam Nayem", employeeId: "1408", designation: "Jr. Graphic Designer" },
  { name: "Md. Abir Hossain", employeeId: "1410", designation: "Graphic Designer" },
  { name: "Md. Yasin Hossain Heemel", employeeId: "1411", designation: "Team Leader" },
  { name: "Md. Mahmudul Hasan", employeeId: "1412", designation: "QC" },
  { name: "Sumon Hasan", employeeId: "1418", designation: "Graphic Designer" },
  { name: "Md. Shohanur Rahman Ashik", employeeId: "1419", designation: "QC" },
  { name: "Md. Uasim Miah", employeeId: "1420", designation: "Sr. Graphic Designer" },
  { name: "Gyana Jyoti Chakma", employeeId: "1421", designation: "Graphic Designer" },
  { name: "Md. Ripon", employeeId: "1422", designation: "Jr. Graphic Designer" },
  { name: "Rohan Sarder", employeeId: "1423", designation: "Graphic Designer" },
  { name: "Prodip Mondal", employeeId: "1424", designation: "Graphic Designer" },
  { name: "Nizam Hossain Khandokar", employeeId: "1426", designation: "Jr. Graphic Designer" },
  { name: "Riaz Hossain", employeeId: "1429", designation: "Team Leader" },
  { name: "Md. Rasel Mollah", employeeId: "1431", designation: "QC" },
  { name: "Salman Rahman Sojib", employeeId: "1433", designation: "Graphic Designer" },
  { name: "Md. Azizul Islam", employeeId: "1435", designation: "Graphic Designer" },
  { name: "Md. Shohel Rana", employeeId: "1436", designation: "Sr. Graphic Designer" },
  { name: "Sohel", employeeId: "1439", designation: "Jr. Graphic Designer" },
  { name: "Md. Tamim", employeeId: "1440", designation: "Jr. Graphic Designer" },
  { name: "Md. Rashel Mia", employeeId: "1441", designation: "Sr. Graphic Designer" },
  { name: "Md. Sojib Mia", employeeId: "1442", designation: "Sr. Graphic Designer" },
  { name: "Md. Shahariar Kabir", employeeId: "1445", designation: "Team Leader" },
  { name: "Md. Rehan Ali", employeeId: "1447", designation: "QC" },
  { name: "Md. Ratan Khan", employeeId: "1449", designation: "Team Leader" },
  { name: "Md. Shariful Islam", employeeId: "1450", designation: "Sr. Graphic Designer" },
  { name: "Anik Siddha", employeeId: "1451", designation: "Graphic Designer" },
  { name: "Ujjal Khan", employeeId: "1453", designation: "Team Leader" },
  { name: "Kibriya Mollik", employeeId: "1454", designation: "Sr. Graphic Designer" },
  { name: "Md. Khalilur Rahman", employeeId: "1455", designation: "Sr. Graphic Designer" },
  { name: "Saimon Hossain (Hridoy)", employeeId: "1457", designation: "Graphic Designer" },
  { name: "Md. Nayeem Sheikh", employeeId: "1458", designation: "Sr. Graphic Designer" },
  { name: "Md. Mydul Islam", employeeId: "1459", designation: "Graphic Designer" },
  { name: "Md. Shaimuzzaman", employeeId: "1460", designation: "Sr. Graphic Designer" },
  { name: "Md. Nasir Uddin", employeeId: "1461", designation: "Sr. Graphic Designer" },
  { name: "S.K Towhidur Rahman", employeeId: "1463", designation: "Jr. Graphic Designer" },
  { name: "Md. Mominul Islam Hira", employeeId: "1464", designation: "Graphic Designer" },
  { name: "Md. Abu Sayed Islam", employeeId: "1465", designation: "Graphic Designer" },
  { name: "Monira Akter", employeeId: "1466", designation: "Graphic Designer" },
  { name: "Md. Jahangir Alam Babu", employeeId: "1467", designation: "Sr. Graphic Designer" },
  { name: "Jubayer Hossain", employeeId: "1468", designation: "Sr. Graphic Designer" },
  { name: "Md. Saiful Amin", employeeId: "1469", designation: "Sr. Graphic Designer" },
  { name: "Md. Mahfugur Rahman Saed", employeeId: "1470", designation: "Sr. Graphic Designer" },
  { name: "Md. Afsar", employeeId: "1471", designation: "Graphic Designer" },
  { name: "Md. Imran Hossain", employeeId: "1472", designation: "Graphic Designer" },
  { name: "Md Asif Babu", employeeId: "1473", designation: "Graphic Designer" },
  { name: "Abul Kalam", employeeId: "1474", designation: "Jr. Graphic Designer" },
  { name: "Md. Tanjil Hossen", employeeId: "1475", designation: "Jr. Graphic Designer" },
  { name: "Md. Rahmat Ali", employeeId: "1477", designation: "Sr. Graphic Designer" },
  { name: "Md. Alomgir Hossain", employeeId: "1478", designation: "Sr. Graphic Designer" },
  { name: "Maidul Islam", employeeId: "1479", designation: "Sr. Graphic Designer" },
  { name: "Md. Sakil Hossen", employeeId: "1480", designation: "Graphic Designer" },
  { name: "Mostakim Chowdhury", employeeId: "1481", designation: "Graphic Designer" },
  { name: "Md. Shourov Howlader", employeeId: "1482", designation: "Graphic Designer" },
  { name: "Sourov Mondal", employeeId: "1483", designation: "Graphic Designer" },
  { name: "Mohammad Aslam Hossain", employeeId: "1484", designation: "Sr. Graphic Designer" },
  { name: "Md. Shakil Ahammed", employeeId: "1485", designation: "Graphic Designer" },
  { name: "Md. Rayhan Mia", employeeId: "1486", designation: "Graphic Designer" },
  { name: "Md. Kamruzzaman", employeeId: "1487", designation: "Graphic Designer" },
  { name: "Md. Atikur Rahman", employeeId: "1488", designation: "Graphic Designer" },
  { name: "Md. Abu Kawsar Labib", employeeId: "1489", designation: "Graphic Designer" },
  { name: "Sujon Mia", employeeId: "1490", designation: "Sr. Graphic Designer" },
  { name: "Md. Shaheen Alam", employeeId: "1491", designation: "Graphic Designer" },
  { name: "Reazul Saoud", employeeId: "1492", designation: "Graphic Designer" },
  { name: "Abu Sayem", employeeId: "2057", designation: "Deputy Manager" },
];

const SEEDED_EMPLOYEES_BY_ID = new Map(
  [...EMPLOYEE_SEED_DATA, ...LOGIN_ADMIN_EMPLOYEES].map((employee) => [employee.employeeId, employee])
);

const DESIGNER_DESIGNATIONS = new Set([
  "jr graphic designer",
  "jr graphics designer",
  "graphic designer",
  "graphics designer",
  "sr graphic designer",
  "sr graphics designer",
]);

const SPECIAL_ACCESS_DESIGNATIONS = new Set([
  "team leader",
  "shift incharge",
  "shift operation manager",
  "project coordinator",
  "boss",
]);

const ADMIN_LOGIN_DESIGNATIONS = new Set([
  "project coordinator",
  "boss",
]);

const SHIFT_INCHARGE_LOGIN_DESIGNATIONS = new Set([
  "shift incharge",
  "assistant production manager",
  "shift operation manager",
]);

const ACCOUNTS_LOGIN_DESIGNATIONS = new Set(["accounts", "deputy manager"]);

export function normalizeEmployeeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_\-.()]/g, " ")
    .replace(/\s+/g, " ");
}

export function normalizeEmployeeSearch(value: string): string {
  return normalizeEmployeeText(value).replace(/\s+/g, "");
}

export function isDesignerDesignation(designation: string): boolean {
  return DESIGNER_DESIGNATIONS.has(normalizeEmployeeText(designation));
}

export function isQcDesignation(designation: string): boolean {
  return normalizeEmployeeText(designation) === "qc";
}

/** Sort order for shift roster columns: Incharge → Team Leader → QC → Designers → other */
export function getRosterColumnSortRank(designation: string): number {
  const normalized = normalizeEmployeeText(designation);
  if (normalized === "shift incharge") return 0;
  if (normalized === "team leader") return 1;
  if (normalized === "qc") return 2;
  if (isDesignerDesignation(designation)) return 3;
  return 4;
}

export type RosterDesignationBucket =
  | "shift_incharge"
  | "team_leader"
  | "qc"
  | "designer"
  | "other";

export const ROSTER_SECTION_LABELS: Record<RosterDesignationBucket, string> = {
  shift_incharge: "Shift Incharge",
  team_leader: "Team Leader",
  qc: "QC",
  designer: "Designer",
  other: "Other",
};

export const ROSTER_SECTION_ORDER: RosterDesignationBucket[] = [
  "shift_incharge",
  "team_leader",
  "qc",
  "designer",
  "other",
];

export function getRosterDesignationBucket(designation: string): RosterDesignationBucket {
  const rank = getRosterColumnSortRank(designation);
  if (rank === 0) return "shift_incharge";
  if (rank === 1) return "team_leader";
  if (rank === 2) return "qc";
  if (rank === 3) return "designer";
  return "other";
}

/** Team leaders and shift incharges may work as both designer and QC on the floor. */
export function isShiftLeadDesignation(designation: string | null | undefined): boolean {
  const bucket = getRosterDesignationBucket(designation ?? "");
  return bucket === "team_leader" || bucket === "shift_incharge";
}

export type ShiftDashboardEmployeeSection =
  | "qc"
  | "designer"
  | "designer_unknown"
  | "team_leader"
  | "shift_management";

const SHIFT_DASHBOARD_EMPLOYEE_SECTION_ORDER: ShiftDashboardEmployeeSection[] = [
  "qc",
  "designer",
  "designer_unknown",
  "team_leader",
  "shift_management",
];

function isShiftManagementDesignation(designation: string): boolean {
  const normalized = normalizeEmployeeText(designation);
  return (
    normalized === "shift incharge" ||
    normalized === "shift operation manager" ||
    normalized === "assistant production manager" ||
    normalized === "manager" ||
    normalized === "project coordinator" ||
    normalized === "boss"
  );
}

/** Shift dashboard employee table section for grouping rows. */
export function getShiftDashboardEmployeeSection(
  designation: string | null | undefined
): ShiftDashboardEmployeeSection {
  const normalized = normalizeEmployeeText(designation ?? "");
  if (normalized === "qc") return "qc";
  if (normalized === "team leader") return "team_leader";
  if (isShiftManagementDesignation(designation ?? "")) return "shift_management";
  if (isDesignerDesignation(designation ?? "")) return "designer";
  return "designer_unknown";
}

export function getShiftDashboardEmployeeSectionRank(
  designation: string | null | undefined
): number {
  const section = getShiftDashboardEmployeeSection(designation);
  const rank = SHIFT_DASHBOARD_EMPLOYEE_SECTION_ORDER.indexOf(section);
  return rank === -1 ? SHIFT_DASHBOARD_EMPLOYEE_SECTION_ORDER.length : rank;
}

export function compareShiftDashboardEmployees(
  a: { employeeId: string | null; name: string; designation?: string | null },
  b: { employeeId: string | null; name: string; designation?: string | null }
): number {
  const sectionDiff =
    getShiftDashboardEmployeeSectionRank(a.designation) -
    getShiftDashboardEmployeeSectionRank(b.designation);
  if (sectionDiff !== 0) return sectionDiff;

  const idA = Number(a.employeeId ?? NaN);
  const idB = Number(b.employeeId ?? NaN);
  if (!Number.isNaN(idA) && !Number.isNaN(idB) && idA !== idB) return idA - idB;
  return a.name.localeCompare(b.name);
}

export function compareRosterColumnEmployees(
  a: { employeeId: string; designation?: string | null },
  b: { employeeId: string; designation?: string | null }
): number {
  const rankDiff =
    getRosterColumnSortRank(a.designation ?? "") - getRosterColumnSortRank(b.designation ?? "");
  if (rankDiff !== 0) return rankDiff;
  return Number(a.employeeId) - Number(b.employeeId);
}

export function isSpecialAccessDesignation(designation: string): boolean {
  return SPECIAL_ACCESS_DESIGNATIONS.has(normalizeEmployeeText(designation));
}

export function getLoginRoleForDesignation(designation: string): EmployeeLoginRole | null {
  const normalized = normalizeEmployeeText(designation);
  if (ADMIN_LOGIN_DESIGNATIONS.has(normalized)) return "admin";
  if (SHIFT_INCHARGE_LOGIN_DESIGNATIONS.has(normalized)) return "shift_incharge";
  if (ACCOUNTS_LOGIN_DESIGNATIONS.has(normalized)) return "accounts";
  if (isDesignerDesignation(designation) || isQcDesignation(designation)) return "employee";
  return null;
}

export function canEmployeeLogin(employee: EmployeeRecord): boolean {
  return getLoginRoleForDesignation(employee.designation) !== null;
}

export function findSeedEmployeeById(employeeId: string): EmployeeRecord | null {
  return SEEDED_EMPLOYEES_BY_ID.get(employeeId.trim()) ?? null;
}

export function canAssignEmployeeAs(employee: EmployeeRecord, role: AssignmentRole): boolean {
  void role;
  if (employee.isActive === false) return false;
  // Designers and QC can fill either assignment slot during order registration.
  // Special-access designations (Team Leader, Shift Incharge, etc.) remain eligible for both.
  return (
    isSpecialAccessDesignation(employee.designation) ||
    isDesignerDesignation(employee.designation) ||
    isQcDesignation(employee.designation)
  );
}

export function formatEmployeeAssignment(employee: EmployeeRecord, role: AssignmentRole): string {
  if (isSpecialAccessDesignation(employee.designation)) {
    return `${employee.name}_${employee.employeeId}_${employee.designation}`;
  }
  if (role === "qc") {
    // Always Name_ID_QC so folder rules stay valid when a designer is assigned as QC.
    return `${employee.name}_${employee.employeeId}_QC`;
  }
  // Designer folders are Name_ID (also used when a QC employee is assigned as designer).
  return `${employee.name}_${employee.employeeId}`;
}

export function employeeMatchesQuery(employee: EmployeeRecord, role: AssignmentRole, query: string): boolean {
  const q = normalizeEmployeeSearch(query);
  if (!q) return true;

  const assignmentName = formatEmployeeAssignment(employee, role);
  return [
    employee.name,
    employee.employeeId,
    employee.designation,
    assignmentName,
  ].some((value) => normalizeEmployeeSearch(value).includes(q));
}

export function employeeIdFromAssignmentLabel(label: string | null | undefined): string | null {
  if (!label) return null;
  const match = label.match(/_(\d+)(?:_|$)/);
  return match?.[1] ?? null;
}

export function resolveEmployeeAssignment(
  employees: EmployeeRecord[],
  rawInput: string,
  role: AssignmentRole
): string | null {
  const input = rawInput.trim();
  if (!input) return null;

  const candidates = employees.filter((employee) => canAssignEmployeeAs(employee, role));
  const exactId = candidates.find((employee) => employee.employeeId === input);
  if (exactId) return formatEmployeeAssignment(exactId, role);

  const normalizedInput = normalizeEmployeeSearch(input);
  const exactAssignment = candidates.find(
    (employee) => normalizeEmployeeSearch(formatEmployeeAssignment(employee, role)) === normalizedInput
  );
  if (exactAssignment) return formatEmployeeAssignment(exactAssignment, role);

  const exactNameMatches = candidates.filter(
    (employee) => normalizeEmployeeSearch(employee.name) === normalizedInput
  );
  if (exactNameMatches.length === 1) {
    return formatEmployeeAssignment(exactNameMatches[0], role);
  }

  return null;
}

function firstHeaderIndex(header: string[], ...aliases: string[]): number | undefined {
  const wanted = new Set(aliases.map((alias) => normalizeEmployeeText(alias)));
  for (let index = 0; index < header.length; index++) {
    const key = normalizeEmployeeText(header[index] ?? "");
    if (wanted.has(key)) return index;
  }
  return undefined;
}

function optionalCell(row: string[], index: number | undefined): string | null {
  if (index == null) return null;
  const value = row[index]?.trim() ?? "";
  return value.length > 0 ? value : null;
}

/** Parse roster dates such as 1-Jan-22, 24 May, 2022, 19-11-1994, 1-March-25. */
export function parseEmployeeDate(value: string | null | undefined): Date | null {
  const raw = value?.trim() ?? "";
  if (!raw) return null;

  const monthMap: Record<string, number> = {
    jan: 0,
    january: 0,
    feb: 1,
    february: 1,
    mar: 2,
    march: 2,
    apr: 3,
    april: 3,
    may: 4,
    jun: 5,
    june: 5,
    jul: 6,
    july: 6,
    aug: 7,
    august: 7,
    sep: 8,
    sept: 8,
    september: 8,
    oct: 9,
    october: 9,
    nov: 10,
    november: 10,
    dec: 11,
    december: 11,
  };

  const normalizeYear = (yearRaw: string): number | null => {
    const year = Number(yearRaw);
    if (!Number.isFinite(year)) return null;
    if (yearRaw.length <= 2) return year >= 70 ? 1900 + year : 2000 + year;
    return year;
  };

  const namedMatch = raw.match(
    /^(\d{1,2})[-\s]+([A-Za-z]+)[-\s,]+(\d{2,4})$/
  );
  if (namedMatch) {
    const day = Number(namedMatch[1]);
    const month = monthMap[namedMatch[2].toLowerCase()];
    const year = normalizeYear(namedMatch[3]);
    if (month == null || year == null || day < 1 || day > 31) return null;
    return new Date(Date.UTC(year, month, day));
  }

  const numericMatch = raw.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})$/);
  if (numericMatch) {
    const day = Number(numericMatch[1]);
    const month = Number(numericMatch[2]) - 1;
    const year = normalizeYear(numericMatch[3]);
    if (year == null || month < 0 || month > 11 || day < 1 || day > 31) return null;
    return new Date(Date.UTC(year, month, day));
  }

  return null;
}

function employeeProfileFromRow(
  row: string[],
  indexes: {
    joiningDate?: number;
    bloodGroup?: number;
    contactNumber?: number;
    emergencyContactNumber?: number;
    emergencyContactRelation?: number;
    email?: number;
    dateOfBirth?: number;
    presentAddress?: number;
  }
): Pick<
  EmployeeRecord,
  | "joiningDate"
  | "bloodGroup"
  | "contactNumber"
  | "emergencyContactNumber"
  | "emergencyContactRelation"
  | "email"
  | "dateOfBirth"
  | "presentAddress"
> {
  return {
    joiningDate: parseEmployeeDate(optionalCell(row, indexes.joiningDate)),
    bloodGroup: optionalCell(row, indexes.bloodGroup),
    contactNumber: optionalCell(row, indexes.contactNumber),
    emergencyContactNumber: optionalCell(row, indexes.emergencyContactNumber),
    emergencyContactRelation: optionalCell(row, indexes.emergencyContactRelation),
    email: optionalCell(row, indexes.email),
    dateOfBirth: parseEmployeeDate(optionalCell(row, indexes.dateOfBirth)),
    presentAddress: optionalCell(row, indexes.presentAddress),
  };
}

export function parseEmployeeCsv(csv: string): EmployeeRecord[] {
  const rows = parseCsv(csv);
  const [header, ...data] = rows;
  if (!header) return [];

  const nameIndex = firstHeaderIndex(header, "name");
  const idIndex = firstHeaderIndex(header, "id", "employee id", "employeeid");
  const designationIndex = firstHeaderIndex(header, "designation");

  if (nameIndex == null || idIndex == null || designationIndex == null) {
    throw new Error("CSV must include Name, ID, and Designation columns");
  }

  const joiningDateIndex = firstHeaderIndex(header, "joining date", "join date");
  const bloodGroupIndex = firstHeaderIndex(header, "blood", "blood group");
  const contactNumberIndex = firstHeaderIndex(header, "contact number", "phone", "mobile");
  const emergencyContactNumberIndex = firstHeaderIndex(
    header,
    "emergency contact",
    "emergency contact number"
  );
  let emergencyContactRelationIndex = firstHeaderIndex(
    header,
    "emergency contact relation",
    "relation",
    "relationship"
  );
  if (
    emergencyContactRelationIndex == null &&
    emergencyContactNumberIndex != null &&
    normalizeEmployeeText(header[emergencyContactNumberIndex + 1] ?? "") === ""
  ) {
    emergencyContactRelationIndex = emergencyContactNumberIndex + 1;
  }
  const emailIndex = firstHeaderIndex(header, "email id", "email", "email address");
  const dateOfBirthIndex = firstHeaderIndex(header, "date of birth", "dob", "birth date");
  const presentAddressIndex = firstHeaderIndex(header, "present address", "address");

  const profileIndexes = {
    joiningDate: joiningDateIndex,
    bloodGroup: bloodGroupIndex,
    contactNumber: contactNumberIndex,
    emergencyContactNumber: emergencyContactNumberIndex,
    emergencyContactRelation: emergencyContactRelationIndex,
    email: emailIndex,
    dateOfBirth: dateOfBirthIndex,
    presentAddress: presentAddressIndex,
  };

  const byEmployeeId = new Map<string, EmployeeRecord>();
  for (const row of data) {
    const name = row[nameIndex]?.trim() ?? "";
    const employeeId = row[idIndex]?.trim() ?? "";
    const designation = row[designationIndex]?.trim() ?? "";
    if (!name || !employeeId || !designation) continue;
    // Skip non-roster legend / percentage rows that sometimes leak into wide exports.
    if (!/^\d+$/.test(employeeId)) continue;

    byEmployeeId.set(employeeId, {
      name,
      employeeId,
      designation,
      isActive: true,
      ...employeeProfileFromRow(row, profileIndexes),
    });
  }

  return [...byEmployeeId.values()].sort((a, b) => Number(a.employeeId) - Number(b.employeeId));
}

export function formatEmployeeDateForCsv(value: Date | null | undefined): string {
  if (!value || Number.isNaN(value.getTime())) return "";
  const day = String(value.getUTCDate()).padStart(2, "0");
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const year = value.getUTCFullYear();
  return `${day}-${month}-${year}`;
}

export function serializeEmployeeCsv(employees: EmployeeRecord[]): string {
  const header = [
    "Name",
    "ID",
    "Designation",
    "Joining Date",
    "Blood",
    "Contact Number",
    "Emergency Contact",
    "Emergency Contact Relation",
    "Email ID",
    "Date of Birth",
    "Present Address",
  ];

  const escape = (value: string): string => {
    if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
    return value;
  };

  const lines = [header.join(",")];
  for (const employee of employees) {
    lines.push(
      [
        employee.name,
        employee.employeeId,
        employee.designation,
        formatEmployeeDateForCsv(employee.joiningDate),
        employee.bloodGroup ?? "",
        employee.contactNumber ?? "",
        employee.emergencyContactNumber ?? "",
        employee.emergencyContactRelation ?? "",
        employee.email ?? "",
        formatEmployeeDateForCsv(employee.dateOfBirth),
        employee.presentAddress ?? "",
      ]
        .map((cell) => escape(String(cell)))
        .join(",")
    );
  }
  return `${lines.join("\n")}\n`;
}

export function toEmployeeUpsertData(employee: EmployeeRecord) {
  return {
    name: employee.name,
    designation: employee.designation,
    isActive: employee.isActive !== false,
    joiningDate: employee.joiningDate ?? null,
    bloodGroup: employee.bloodGroup ?? null,
    contactNumber: employee.contactNumber ?? null,
    emergencyContactNumber: employee.emergencyContactNumber ?? null,
    emergencyContactRelation: employee.emergencyContactRelation ?? null,
    email: employee.email ?? null,
    dateOfBirth: employee.dateOfBirth ?? null,
    presentAddress: employee.presentAddress ?? null,
  };
}

function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    const next = csv[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        field += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i++;
      row.push(field);
      if (row.some((value) => value.trim().length > 0)) rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  row.push(field);
  if (row.some((value) => value.trim().length > 0)) rows.push(row);
  return rows;
}
