import path from "node:path";
import type { AgentEventPayload } from "@production-tracker/shared-types";
import { IMAGE_EXTENSIONS } from "@production-tracker/shared-types";

export interface WatchEntryLike {
  orderId: string;
  orderPath: string;
}

export function isImageFileName(fileName: string): boolean {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

/** True when filePath is an image inside a designer root folder under orderPath. */
export function isDesignerFolderImagePath(
  filePath: string,
  orderPath: string,
  isDesignerFilePath: (filePath: string, orderPath: string) => boolean
): boolean {
  const fileName = path.basename(filePath);
  if (!isImageFileName(fileName)) return false;
  return isDesignerFilePath(path.resolve(filePath), orderPath);
}

export function buildDesignerCopyReadEvents(
  clipboardPaths: string[],
  watchEntries: Iterable<WatchEntryLike>,
  isDesignerFilePath: (filePath: string, orderPath: string) => boolean,
  makeEvent: (
    entry: WatchEntryLike,
    partial: Pick<AgentEventPayload, "eventType" | "filePath" | "fileName" | "accessKind">
  ) => AgentEventPayload
): AgentEventPayload[] {
  const events: AgentEventPayload[] = [];
  const seen = new Set<string>();

  for (const rawPath of clipboardPaths) {
    const filePath = path.resolve(rawPath);
    const fileName = path.basename(filePath);
    if (!isImageFileName(fileName)) continue;

    for (const entry of watchEntries) {
      if (!isDesignerFolderImagePath(filePath, entry.orderPath, isDesignerFilePath)) continue;

      const key = `${entry.orderId}:${filePath.toLowerCase()}`;
      if (seen.has(key)) break;
      seen.add(key);

      events.push(
        makeEvent(entry, {
          eventType: "file_access_changed",
          filePath,
          fileName,
          accessKind: "read",
        })
      );
      break;
    }
  }

  return events;
}
