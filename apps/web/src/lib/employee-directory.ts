export type EmployeeRecord = {
  name: string;
  employeeId: string;
  designation: string;
};

export type AssignmentRole = "designer" | "qc";
export type EmployeeLoginRole = "admin" | "shift_incharge";

export const LOGIN_ADMIN_EMPLOYEES: EmployeeRecord[] = [
  { name: "Sifat Sami", employeeId: "2061", designation: "Project Coordinator" },
  { name: "Superadmin", employeeId: "1238", designation: "Boss" },
];

export const EMPLOYEE_SEED_DATA: EmployeeRecord[] = [
  { name: "Sakil Khan", employeeId: "1003", designation: "Shift Operation Manager" },
  { name: "Raju Ahmed", employeeId: "1028", designation: "Shift Operation Manager" },
  { name: "Md. Mizanur Rahman Riyad", employeeId: "1032", designation: "Shift Incharge" },
  { name: "Jobair Ahmed", employeeId: "1056", designation: "Shift Incharge" },
  { name: "Md. Imran Shikdar Niloy", employeeId: "1086", designation: "Shift Incharge" },
  { name: "Md. Robin Mollah", employeeId: "1015", designation: "Team Leader" },
  { name: "Md. Shawon Khan", employeeId: "1036", designation: "Sr. Graphic Designer" },
  { name: "Md. Saydul Islam", employeeId: "1060", designation: "QC" },
  { name: "Md. Biplob Wased", employeeId: "1075", designation: "QC" },
  { name: "Biplob Sarkar", employeeId: "1076", designation: "QC" },
  { name: "Md. Al-Aminor Rahman", employeeId: "1098", designation: "Sr. Graphic Designer" },
  { name: "Md. Hasanur Hahman", employeeId: "1127", designation: "Graphic Designer" },
  { name: "Md. Nur Alam Mia", employeeId: "1142", designation: "Sr. Graphic Designer" },
  { name: "Md. Mostakim", employeeId: "1148", designation: "Sr. Graphic Designer" },
  { name: "Md. Rashidul Hoque", employeeId: "1159", designation: "Graphic Designer" },
  { name: "Md. Rajib Hawlader", employeeId: "1173", designation: "Graphic Designer" },
  { name: "Omi Howlader", employeeId: "1175", designation: "Graphic Designer" },
  { name: "Md. Easin Mia", employeeId: "1186", designation: "Sr. Graphic Designer" },
  { name: "Md. Abul Basar", employeeId: "1189", designation: "Sr. Graphic Designer" },
  { name: "Astik Mondol", employeeId: "1190", designation: "Jr. Graphic Designer" },
  { name: "Sakibul Islam Maruf", employeeId: "1191", designation: "Production Trainer" },
  { name: "Nazmul Hossen", employeeId: "1196", designation: "Sr. Graphic Designer" },
  { name: "Arifur Rashid", employeeId: "1198", designation: "Team Leader" },
  { name: "Md. Sohag Sikder", employeeId: "1215", designation: "Sr. Graphic Designer" },
  { name: "Md. Sohag", employeeId: "1216", designation: "Sr. Graphic Designer" },
  { name: "Md. Abu Bakor Siddik (Sabbir)", employeeId: "1220", designation: "Team Leader" },
  { name: "Md. Fakhrul Islam", employeeId: "1224", designation: "Graphic Designer" },
  { name: "Md. Zahangir Alam", employeeId: "1226", designation: "Sr. Graphic Designer" },
  { name: "Md. Kamrul Islam", employeeId: "1229", designation: "Graphic Designer" },
  { name: "Gobindo Kabiraj", employeeId: "1235", designation: "Sr. Graphic Designer" },
  { name: "Sabbir Hossan Forhad", employeeId: "1236", designation: "Sr. Graphic Designer" },
  { name: "Mohammad Ramzan Hossain", employeeId: "1239", designation: "Graphic Designer" },
  { name: "Md. Riaz Uddin", employeeId: "1249", designation: "Sr. Graphic Designer" },
  { name: "S.M Himel", employeeId: "1264", designation: "Graphic Designer" },
  { name: "Redoy Mia", employeeId: "1266", designation: "Graphic Designer" },
  { name: "Md. Masud Rana (Anik)", employeeId: "1267", designation: "Graphic Designer" },
  { name: "Md. Manik", employeeId: "1272", designation: "Graphic Designer" },
  { name: "Md. Jahirul", employeeId: "1275", designation: "Graphic Designer" },
  { name: "Hasan Mia", employeeId: "1278", designation: "Graphic Designer" },
  { name: "Abdul Aziz", employeeId: "1279", designation: "Sr. Graphic Designer" },
  { name: "Md. Rajib Dhaly", employeeId: "1281", designation: "Graphic Designer" },
  { name: "Mahfus Sorder", employeeId: "1283", designation: "Graphic Designer" },
  { name: "Shahinur Rahman", employeeId: "1284", designation: "Graphic Designer" },
  { name: "Md. Imran Dewan", employeeId: "1286", designation: "Graphic Designer" },
  { name: "Sayed Shair Hossain (Pappu)", employeeId: "1288", designation: "Team Leader" },
  { name: "Md. Nayem Islam", employeeId: "1293", designation: "Graphic Designer" },
  { name: "Md. Kawsar Mia", employeeId: "1302", designation: "Jr. Graphic Designer" },
  { name: "Akash Sordar", employeeId: "1304", designation: "Graphic Designer" },
  { name: "Md. Al-Amin", employeeId: "1306", designation: "Graphic Designer" },
  { name: "Md. Nazmul Islam", employeeId: "1309", designation: "Graphic Designer" },
  { name: "Arif Hossain Munna", employeeId: "1315", designation: "Jr. Graphic Designer" },
  { name: "Md. Shazidur Rahman Emon", employeeId: "1316", designation: "Jr. Graphic Designer" },
  { name: "Tahsinur Rahman Tahsin", employeeId: "1317", designation: "Jr. Graphic Designer" },
  { name: "Md. Yasin Hossain", employeeId: "1318", designation: "Jr. Graphic Designer" },
  { name: "Md. Morshedul Islam", employeeId: "1319", designation: "Graphic Designer" },
  { name: "Omer Faruk", employeeId: "1324", designation: "Graphic Designer" },
  { name: "Shafdat Hossain", employeeId: "1325", designation: "Sr. Graphic Designer" },
  { name: "Md. Abdullah-Al-Mamum", employeeId: "1326", designation: "Graphic Designer" },
  { name: "Hridoy Chandra Das", employeeId: "1331", designation: "Jr. Graphic Designer" },
  { name: "Md. Mehedi Hasan Shaon", employeeId: "1338", designation: "Graphic Designer" },
  { name: "Md. Hasib Howlader", employeeId: "1341", designation: "Graphic Designer" },
  { name: "Md. Asaduzzaman", employeeId: "1345", designation: "Sr. Graphic Designer" },
  { name: "Diman", employeeId: "1346", designation: "Graphic Designer" },
  { name: "Md. Saharia Sikder", employeeId: "1347", designation: "Graphic Designer" },
  { name: "Emon Kabiraj", employeeId: "1349", designation: "Jr. Graphic Designer" },
  { name: "Al Hasan Riaz", employeeId: "1351", designation: "Sr. Graphic Designer" },
  { name: "Md. Tuhin", employeeId: "1352", designation: "Graphic Designer" },
  { name: "Md. Arafat Islam", employeeId: "1353", designation: "Jr. Graphic Designer" },
  { name: "Md. Mehedi Hasan Shuvo", employeeId: "1356", designation: "Graphic Designer" },
  { name: "Mohammad Rashed Khan", employeeId: "1357", designation: "Graphic Designer" },
  { name: "Md. Ruman Mia", employeeId: "1362", designation: "Graphic Designer" },
  { name: "Maksoda Akter", employeeId: "1365", designation: "Graphic Designer" },
  { name: "Mizanur Rahman", employeeId: "1366", designation: "Graphic Designer" },
  { name: "Nafiz Alamin", employeeId: "1367", designation: "Graphic Designer" },
  { name: "Miraz Hossain", employeeId: "1368", designation: "Jr. Graphic Designer" },
  { name: "Md. Tanvir Hossain", employeeId: "1369", designation: "Team Leader" },
  { name: "Mir Sydur Rahman", employeeId: "1374", designation: "QC" },
  { name: "Mijanur Shikder", employeeId: "1376", designation: "Graphic Designer" },
  { name: "Md. Jibon Hossen", employeeId: "1377", designation: "Graphic Designer" },
  { name: "Md. Sourov", employeeId: "1378", designation: "Graphic Designer" },
  { name: "Md. Sakim Shah", employeeId: "1379", designation: "Graphic Designer" },
  { name: "Md. Jahirul Islam", employeeId: "1381", designation: "QC" },
  { name: "Mohammad Shahadat Hosen", employeeId: "1383", designation: "Graphic Designer" },
  { name: "Md. Rofiqul Islam", employeeId: "1384", designation: "Graphic Designer" },
  { name: "Md. Rahad Khan", employeeId: "1388", designation: "Graphic Designer" },
  { name: "Md. Pervej Sarder", employeeId: "1389", designation: "Graphic Designer" },
  { name: "Md. Avik Hasan", employeeId: "1390", designation: "Graphic Designer" },
  { name: "SK. Md. Suzan", employeeId: "1391", designation: "Graphic Designer" },
  { name: "Ismail Hossain", employeeId: "1396", designation: "Sr. Graphic Designer" },
  { name: "Md. Redoun", employeeId: "1398", designation: "Jr. Graphic Designer" },
  { name: "Md. Rasel Mia", employeeId: "1399", designation: "Jr. Graphic Designer" },
  { name: "Sadek Hosen", employeeId: "1402", designation: "Jr. Graphic Designer" },
  { name: "Tarikul Islam", employeeId: "1403", designation: "Jr. Graphic Designer" },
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
  { name: "Shahriar Ahmed", employeeId: "1430", designation: "Team Leader" },
  { name: "Md. Rasel Mollah", employeeId: "1431", designation: "QC" },
  { name: "Masud Rana", employeeId: "1432", designation: "Sr. Graphic Designer" },
  { name: "Salman Rahman Sojib", employeeId: "1433", designation: "Graphic Designer" },
  { name: "Md. Rubel", employeeId: "1434", designation: "Graphic Designer" },
  { name: "Md. Azizul Islam", employeeId: "1435", designation: "Graphic Designer" },
  { name: "Md. Shohel Rana", employeeId: "1436", designation: "Sr. Graphic Designer" },
  { name: "Md. Mominur Rahman", employeeId: "1438", designation: "Sr. Graphic Designer" },
  { name: "Sohel", employeeId: "1439", designation: "Jr. Graphic Designer" },
  { name: "Md. Tamim", employeeId: "1440", designation: "Jr. Graphic Designer" },
  { name: "Md. Rashel Mia", employeeId: "1441", designation: "Sr. Graphic Designer" },
  { name: "Md. Sojib Mia", employeeId: "1442", designation: "Sr. Graphic Designer" },
  { name: "Shohel Hossain", employeeId: "1444", designation: "Graphic Designer" },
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
  { name: "Md. Sabbir Ahmed (Shishir)", employeeId: "1462", designation: "Graphic Designer" },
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
  "assistant production manager",
  "shift operation manager",
  "project coordinator",
  "boss",
]);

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
  if (normalized === "shift incharge") return "shift_incharge";
  return null;
}

export function canEmployeeLogin(employee: EmployeeRecord): boolean {
  return getLoginRoleForDesignation(employee.designation) !== null;
}

export function findSeedEmployeeById(employeeId: string): EmployeeRecord | null {
  return SEEDED_EMPLOYEES_BY_ID.get(employeeId.trim()) ?? null;
}

export function canAssignEmployeeAs(employee: EmployeeRecord, role: AssignmentRole): boolean {
  if (isSpecialAccessDesignation(employee.designation)) return true;
  if (role === "designer") return isDesignerDesignation(employee.designation);
  return isQcDesignation(employee.designation);
}

export function formatEmployeeAssignment(employee: EmployeeRecord, role: AssignmentRole): string {
  if (isSpecialAccessDesignation(employee.designation)) {
    return `${employee.name}_${employee.employeeId}_${employee.designation}`;
  }
  if (role === "qc") {
    return `${employee.name}_${employee.employeeId}_${employee.designation}`;
  }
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

export function parseEmployeeCsv(csv: string): EmployeeRecord[] {
  const rows = parseCsv(csv);
  const [header, ...data] = rows;
  if (!header) return [];

  const headerMap = new Map(header.map((name, index) => [normalizeEmployeeText(name), index]));
  const nameIndex = headerMap.get("name");
  const idIndex = headerMap.get("id") ?? headerMap.get("employee id") ?? headerMap.get("employeeid");
  const designationIndex = headerMap.get("designation");

  if (nameIndex == null || idIndex == null || designationIndex == null) {
    throw new Error("CSV must include Name, ID, and Designation columns");
  }

  const byEmployeeId = new Map<string, EmployeeRecord>();
  for (const row of data) {
    const name = row[nameIndex]?.trim() ?? "";
    const employeeId = row[idIndex]?.trim() ?? "";
    const designation = row[designationIndex]?.trim() ?? "";
    if (!name || !employeeId || !designation) continue;

    byEmployeeId.set(employeeId, {
      name,
      employeeId,
      designation,
    });
  }

  return [...byEmployeeId.values()].sort((a, b) => Number(a.employeeId) - Number(b.employeeId));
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
