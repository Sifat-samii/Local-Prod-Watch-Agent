export type DailyOrderListRow = {
  workDate: string; // YYYY-MM-DD
  clientName: string;
  orderName: string;
  quantity: number;
};

export type DailyOrderVolumePoint = {
  workDate: string;
  availableOrders: number;
  availableFiles: number;
  registeredOrders: number;
  registeredFiles: number;
  completedFiles: number;
};

export type DailyOrderVolumeSummary = {
  availableOrders: number;
  availableFiles: number;
  registeredOrders: number;
  registeredFiles: number;
  completedFiles: number;
};

/**
 * Parse a spreadsheet date that may be DD/MM/YYYY or MM/DD/YYYY.
 * When unambiguous (one side > 12), use that. Otherwise prefer DD/MM (ops locale).
 * Reject years outside [minYear, maxYear].
 */
export function parseDailyOrderListDate(
  raw: string,
  options?: { minYear?: number; maxYear?: number }
): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const year = Number(match[3]);
  const minYear = options?.minYear ?? 2026;
  const maxYear = options?.maxYear ?? 2026;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(year)) return null;
  if (year < minYear || year > maxYear) return null;

  let day: number;
  let month: number;
  if (a > 12 && b >= 1 && b <= 12) {
    day = a;
    month = b;
  } else if (b > 12 && a >= 1 && a <= 12) {
    month = a;
    day = b;
  } else if (a >= 1 && a <= 12 && b >= 1 && b <= 12) {
    // Ambiguous — prefer DD/MM for this production floor.
    day = a;
    month = b;
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

export function parseDailyOrderListCsv(csvText: string): DailyOrderListRow[] {
  const rows: DailyOrderListRow[] = [];
  const lines = csvText.split(/\r?\n/);

  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = splitCsvLine(line);
    if (cols.length < 4) continue;
    const dateRaw = (cols[0] ?? "").trim();
    const clientName = (cols[1] ?? "").trim();
    const orderName = (cols[2] ?? "").trim();
    const quantityRaw = (cols[3] ?? "").trim();

    if (/^date$/i.test(dateRaw)) continue;
    if (!dateRaw || !orderName) continue;

    const workDate = parseDailyOrderListDate(dateRaw);
    if (!workDate) continue;

    const quantity = Number(quantityRaw.replace(/,/g, ""));
    if (!Number.isFinite(quantity) || quantity < 0) continue;

    rows.push({
      workDate,
      clientName,
      orderName,
      quantity: Math.floor(quantity),
    });
  }

  return rows;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === "," && !inQuotes) {
      out.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out;
}

export function aggregateAvailableOrdersByDate(
  rows: DailyOrderListRow[],
  fromDate: string,
  toDate: string
): Map<string, { orderCount: number; fileQuantity: number }> {
  const map = new Map<string, { orderCount: number; fileQuantity: number }>();
  for (const row of rows) {
    if (row.workDate < fromDate || row.workDate > toDate) continue;
    const prev = map.get(row.workDate) ?? { orderCount: 0, fileQuantity: 0 };
    prev.orderCount += 1;
    prev.fileQuantity += row.quantity;
    map.set(row.workDate, prev);
  }
  return map;
}

export function mergeAvailableVsRegisteredSeries(input: {
  fromDate: string;
  toDate: string;
  availableByDate: Map<string, { orderCount: number; fileQuantity: number }>;
  registeredByDate: Map<string, { orderCount: number; fileQuantity: number }>;
  completedFilesByDate?: Map<string, number>;
}): { series: DailyOrderVolumePoint[]; totals: DailyOrderVolumeSummary } {
  const dates = enumerateDatesInclusive(input.fromDate, input.toDate);
  const series: DailyOrderVolumePoint[] = dates.map((workDate) => {
    const available = input.availableByDate.get(workDate) ?? {
      orderCount: 0,
      fileQuantity: 0,
    };
    const registered = input.registeredByDate.get(workDate) ?? {
      orderCount: 0,
      fileQuantity: 0,
    };
    return {
      workDate,
      availableOrders: available.orderCount,
      availableFiles: available.fileQuantity,
      registeredOrders: registered.orderCount,
      registeredFiles: registered.fileQuantity,
      completedFiles: input.completedFilesByDate?.get(workDate) ?? 0,
    };
  });

  const totals = series.reduce<DailyOrderVolumeSummary>(
    (acc, row) => {
      acc.availableOrders += row.availableOrders;
      acc.availableFiles += row.availableFiles;
      acc.registeredOrders += row.registeredOrders;
      acc.registeredFiles += row.registeredFiles;
      acc.completedFiles += row.completedFiles;
      return acc;
    },
    {
      availableOrders: 0,
      availableFiles: 0,
      registeredOrders: 0,
      registeredFiles: 0,
      completedFiles: 0,
    }
  );

  return { series, totals };
}

export function enumerateDatesInclusive(fromDate: string, toDate: string): string[] {
  const [from, to] = fromDate <= toDate ? [fromDate, toDate] : [toDate, fromDate];
  const out: string[] = [];
  const cursor = parseIsoDateLocal(from);
  const end = parseIsoDateLocal(to);
  if (!cursor || !end) return out;
  while (cursor <= end) {
    out.push(formatIsoDateLocal(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

function parseIsoDateLocal(value: string): Date | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Calendar YYYY-MM-DD in Asia/Dhaka for a timestamp. */
export function formatWorkDateInDhaka(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
