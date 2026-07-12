const ALLOWED_TRACKED_DRIVES = new Set(["Z", "D", "E"]);

export function getWindowsDriveLetter(filePath: string): string | null {
  const match = filePath.trim().match(/^([a-zA-Z]):[\\/]/);
  return match ? match[1]!.toUpperCase() : null;
}

export function isAllowedTrackedDrive(filePath: string): boolean {
  const drive = getWindowsDriveLetter(filePath);
  return drive != null && ALLOWED_TRACKED_DRIVES.has(drive);
}

export function validateTrackedDrive(
  filePath: string,
  label = "Path"
): { ok: true } | { ok: false; error: string } {
  const drive = getWindowsDriveLetter(filePath);
  if (!drive) {
    return {
      ok: false,
      error: `${label} must use a mapped drive path: Z:, D:, or E:.`,
    };
  }
  if (!ALLOWED_TRACKED_DRIVES.has(drive)) {
    return {
      ok: false,
      error: `${label} must be on Z:, D:, or E:. C: is not allowed for production tracking.`,
    };
  }
  return { ok: true };
}
