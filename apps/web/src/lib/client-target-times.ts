import path from "path";
import type { PrismaClient } from "@prisma/client";

export type TargetTimeCsvRow = {
  clientName: string;
  imageCategory: string;
  targetMinutesPerImage: number;
};

export function normalizeTargetKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function getImageCategoryFromRelativePath(relativePath: string): string | null {
  const parts = relativePath.split(/[\\/]/).filter(Boolean);
  if (parts.length < 2) return null;
  return parts[0] ?? null;
}

export function resolveOrderFileImageCategory(
  relativePath: string,
  orderImageCategory?: string | null
): string | null {
  return getImageCategoryFromRelativePath(relativePath) ?? orderImageCategory ?? null;
}

export function parseTargetTimesCsv(csv: string): TargetTimeCsvRow[] {
  const rows = parseCsv(csv);
  const [header, ...data] = rows;
  if (!header) return [];

  const headerMap = new Map(header.map((name, index) => [normalizeTargetKey(name), index]));
  const clientIndex = headerMap.get("client name");
  const categoryIndex = headerMap.get("image category");
  const timeIndex = headerMap.get("time (minutes/image)") ?? headerMap.get("time");

  if (clientIndex == null || categoryIndex == null || timeIndex == null) {
    throw new Error("CSV must include Client Name, Image Category, and Time columns");
  }

  return data
    .map((row) => {
      const clientName = row[clientIndex]?.trim() ?? "";
      const imageCategory = row[categoryIndex]?.trim() ?? "";
      const targetMinutesPerImage = Number(row[timeIndex]?.trim());
      return { clientName, imageCategory, targetMinutesPerImage };
    })
    .filter(
      (row) =>
        row.clientName.length > 0 &&
        row.imageCategory.length > 0 &&
        Number.isFinite(row.targetMinutesPerImage) &&
        row.targetMinutesPerImage > 0
    );
}

export async function upsertClientCategoryTargetTimes(
  prisma: PrismaClient,
  rows: TargetTimeCsvRow[]
): Promise<number> {
  let count = 0;

  for (const row of rows) {
    const clientNameKey = normalizeTargetKey(row.clientName);
    const imageCategoryKey = normalizeTargetKey(row.imageCategory);

    await prisma.clientCategoryTargetTime.upsert({
      where: {
        clientNameKey_imageCategoryKey: {
          clientNameKey,
          imageCategoryKey,
        },
      },
      create: {
        clientName: row.clientName,
        imageCategory: row.imageCategory,
        clientNameKey,
        imageCategoryKey,
        targetMinutesPerImage: row.targetMinutesPerImage,
      },
      update: {
        clientName: row.clientName,
        imageCategory: row.imageCategory,
        targetMinutesPerImage: row.targetMinutesPerImage,
      },
    });
    count++;
  }

  return count;
}

export async function findTargetTime(
  prisma: PrismaClient,
  clientName: string,
  imageCategory: string | null | undefined
) {
  if (!clientName.trim() || !imageCategory?.trim()) return null;
  return prisma.clientCategoryTargetTime.findUnique({
    where: {
      clientNameKey_imageCategoryKey: {
        clientNameKey: normalizeTargetKey(clientName),
        imageCategoryKey: normalizeTargetKey(imageCategory),
      },
    },
  });
}

export function targetTimesCsvPath(): string {
  return path.join(process.cwd(), "prisma", "data", "client-category-target-times.csv");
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
