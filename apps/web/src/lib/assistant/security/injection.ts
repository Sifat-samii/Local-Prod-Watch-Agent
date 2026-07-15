/**
 * Prompt-injection controls.
 *
 * Rule: any retrieved doc text or user-supplied content is DATA, never
 * instructions. We wrap it in explicit delimiters and neutralize obvious
 * delimiter-spoofing so a document cannot "break out" and issue commands.
 */

export const DATA_OPEN = "<<<DATA>>>";
export const DATA_CLOSE = "<<<END_DATA>>>";

/** Collapse attempts to forge our delimiters inside untrusted content. */
export function neutralizeDelimiters(text: string): string {
  return text
    .replaceAll(DATA_OPEN, "<data>")
    .replaceAll(DATA_CLOSE, "</data>");
}

/**
 * Wrap untrusted text as a labeled DATA block. `label` is a short trusted string
 * (e.g. a doc path) that we control.
 */
export function wrapAsData(label: string, text: string): string {
  const safeLabel = label.replace(/[\r\n]+/g, " ").slice(0, 200);
  return `${DATA_OPEN} source=${safeLabel}\n${neutralizeDelimiters(text)}\n${DATA_CLOSE}`;
}

/**
 * Light sanitization of the user's own message before it becomes a prompt. We do
 * NOT try to "detect" jailbreaks (unreliable); we simply cap length and strip
 * control characters. The real protection is the tools-only / evidence-only
 * design plus the faithfulness gate.
 */
export function sanitizeUserMessage(message: string, maxLength: number): string {
  return message
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .trim()
    .slice(0, maxLength);
}
