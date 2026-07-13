type CursorPayload = {
  sort: string;
  key: string;
  id: string;
};

export function encodeOperationsCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeOperationsCursor(
  value: string | null,
  expectedSort: string
): CursorPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as CursorPayload;
    if (
      parsed.sort !== expectedSort ||
      typeof parsed.key !== "string" ||
      typeof parsed.id !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
