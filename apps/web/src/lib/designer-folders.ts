import fs from "fs/promises";
import path from "path";
import { isValidAssignmentFormat, isValidQcAssignmentFormat, toQcCheckFolderName } from "./folder-utils";

export const NEED_QC_FOLDER_NAME = "_Need_QC";
export const NEED_CORRECTION_FOLDER_NAME = "_Need_Correction";
export const QC_DONE_FOLDER_NAME = "_QC_Done";
export const FINAL_DONE_FOLDER_NAME = "_Final Done";

export const SYSTEM_ORDER_FOLDERS = [
  NEED_QC_FOLDER_NAME,
  NEED_CORRECTION_FOLDER_NAME,
  QC_DONE_FOLDER_NAME,
] as const;

function resolveDesignerFolderPath(orderPath: string, designerName: string): string | null {
  const name = designerName.trim();
  if (!isValidAssignmentFormat(name)) return null;

  const orderRoot = path.resolve(orderPath);
  const folderPath = path.resolve(orderRoot, name);
  if (path.dirname(folderPath) !== orderRoot) return null;
  return folderPath;
}

function resolveQcFolderPath(orderPath: string, qcName: string): string | null {
  const name = qcName.trim();
  if (!isValidQcAssignmentFormat(name)) return null;
  const folderName = toQcCheckFolderName(name);
  if (!folderName) return null;

  const orderRoot = path.resolve(orderPath);
  const needQcRoot = path.resolve(orderRoot, NEED_QC_FOLDER_NAME);
  const folderPath = path.resolve(needQcRoot, folderName);
  if (path.dirname(folderPath) !== needQcRoot) return null;
  return folderPath;
}

function resolveDesignerSubmissionFolderPath(orderPath: string, designerName: string): string | null {
  const name = designerName.trim();
  if (!isValidAssignmentFormat(name)) return null;

  const orderRoot = path.resolve(orderPath);
  const needQcRoot = path.resolve(orderRoot, NEED_QC_FOLDER_NAME);
  const folderPath = path.resolve(needQcRoot, name);
  if (path.dirname(folderPath) !== needQcRoot) return null;
  return folderPath;
}

export async function ensureDesignerFolders(orderPath: string, designerNames: string[]): Promise<string[]> {
  const createdOrExisting: string[] = [];

  for (const designerName of designerNames) {
    const folderPath = resolveDesignerFolderPath(orderPath, designerName);
    if (!folderPath) continue;
    await fs.mkdir(folderPath, { recursive: true });
    createdOrExisting.push(path.basename(folderPath));
  }

  return createdOrExisting;
}

export async function ensureDesignerSubmissionFolders(orderPath: string, designerNames: string[]): Promise<string[]> {
  const createdOrExisting: string[] = [];

  for (const designerName of designerNames) {
    const folderPath = resolveDesignerSubmissionFolderPath(orderPath, designerName);
    if (!folderPath) continue;
    await fs.mkdir(folderPath, { recursive: true });
    createdOrExisting.push(path.basename(folderPath));
  }

  return createdOrExisting;
}

export async function ensureSystemOrderFolders(orderPath: string): Promise<string[]> {
  const orderRoot = path.resolve(orderPath);
  const createdOrExisting: string[] = [];

  for (const folderName of SYSTEM_ORDER_FOLDERS) {
    const folderPath = path.resolve(orderRoot, folderName);
    if (path.dirname(folderPath) !== orderRoot) continue;
    await fs.mkdir(folderPath, { recursive: true });
    createdOrExisting.push(path.basename(folderPath));
  }

  return createdOrExisting;
}

export async function deleteDesignerFolder(orderPath: string, designerName: string): Promise<boolean> {
  const folderPath = resolveDesignerFolderPath(orderPath, designerName);
  if (!folderPath) return false;

  await fs.rm(folderPath, { recursive: true, force: true });
  return true;
}

export async function ensureQcFolders(orderPath: string, qcNames: string[]): Promise<string[]> {
  const createdOrExisting: string[] = [];

  for (const qcName of qcNames) {
    const folderPath = resolveQcFolderPath(orderPath, qcName);
    if (!folderPath) continue;
    await fs.mkdir(folderPath, { recursive: true });
    createdOrExisting.push(path.basename(folderPath));
  }

  return createdOrExisting;
}

export async function ensureFinalDoneOrderFolder(finalDonePath: string, mainOrderName: string): Promise<string | null> {
  const root = path.resolve(finalDonePath.trim());
  const name = mainOrderName.trim();
  if (!root || !name) return null;

  const orderFolderPath = path.resolve(root, name);
  if (path.dirname(orderFolderPath) !== root) return null;
  await fs.mkdir(orderFolderPath, { recursive: true });
  return orderFolderPath;
}

export async function ensureFinalDoneCategoryFolder(
  finalDoneRootPath: string,
  mainOrderName: string,
  categoryName: string
): Promise<string | null> {
  const mainFolderPath = await ensureFinalDoneOrderFolder(finalDoneRootPath, mainOrderName);
  if (!mainFolderPath) return null;

  const category = categoryName.trim();
  if (!category) return null;

  const categoryFolderPath = path.resolve(mainFolderPath, category);
  if (path.dirname(categoryFolderPath) !== mainFolderPath) return null;
  await fs.mkdir(categoryFolderPath, { recursive: true });
  return categoryFolderPath;
}

export async function deleteQcFolder(orderPath: string, qcName: string): Promise<boolean> {
  const folderPath = resolveQcFolderPath(orderPath, qcName);
  if (!folderPath) return false;

  await fs.rm(folderPath, { recursive: true, force: true });
  return true;
}
