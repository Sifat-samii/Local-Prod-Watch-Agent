import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const execFileAsync = promisify(execFile);

const CLIPBOARD_PS = [
  "-NoProfile",
  "-STA",
  "-Command",
  [
    "Add-Type -AssemblyName System.Windows.Forms",
    "$list = [System.Windows.Forms.Clipboard]::GetFileDropList()",
    "if ($list -and $list.Count -gt 0) {",
    "  foreach ($item in $list) { Write-Output $item }",
    "}",
  ].join("; "),
];

/** Read Windows Explorer file copy clipboard (Ctrl+C file selection). */
export async function readClipboardFileDropPaths(): Promise<string[]> {
  if (process.platform !== "win32") return [];
  try {
    const { stdout } = await execFileAsync("powershell.exe", CLIPBOARD_PS, {
      timeout: 3000,
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
    });
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function clipboardFileSetSignature(paths: string[]): string {
  return paths
    .map((p) => path.resolve(p).toLowerCase())
    .sort()
    .join("\0");
}
