/**
 * Canonical workflow vocabulary used by the faithfulness gate.
 *
 * These mirror `packages/shared-types` (WorkflowStatus / OrderStatus) plus the
 * documented folder + lifecycle terms in AGENTS.md / docs/WORKFLOW.md. They are
 * the allowlist of status-shaped tokens the assistant may legitimately mention.
 * Anything status-shaped that is NOT here and NOT present in retrieved evidence
 * is treated as an invented status (hard fail).
 */

// Active WorkflowItem statuses (packages/shared-types WorkflowStatus).
export const WORKFLOW_ITEM_STATUSES = [
  "not_started",
  "not_started_reverted",
  "in_progress",
  "need_qc",
  "need_correction",
  "error_file_name",
  "qc_in_progress",
  "completed",
  "final_qc",
  "final_qc_completed",
  "critical_error",
] as const;

// Order / MainOrder statuses (packages/shared-types OrderStatus).
export const ORDER_STATUSES = [
  "not_started",
  "in_progress",
  "final_qc",
  "final_qc_completed",
  "ready_to_upload",
  "qc_done",
  "ready_to_deliver",
] as const;

// Secondary flags / lifecycle markers referenced across docs.
export const SECONDARY_STATUSES = [
  "wrong_folder",
  "newly_added",
  "missing_target_time",
  "uploaded",
] as const;

/**
 * Known-but-inactive terms. Legitimately mentionable (e.g. "there is no active
 * `in_qc` status"), but must never be described as active/current.
 */
export const LEGACY_STATUSES = ["in_qc"] as const;

export const KNOWN_STATUS_TOKENS: ReadonlySet<string> = new Set<string>([
  ...WORKFLOW_ITEM_STATUSES,
  ...ORDER_STATUSES,
  ...SECONDARY_STATUSES,
  ...LEGACY_STATUSES,
]);

export const INACTIVE_STATUS_TOKENS: ReadonlySet<string> = new Set<string>(LEGACY_STATUSES);

/** Matches snake_case status-shaped tokens, e.g. `qc_in_progress`, `in_qc`. */
export const STATUS_TOKEN_PATTERN = /\b[a-z]+(?:_[a-z]+)+\b/g;

export function extractStatusTokens(text: string): string[] {
  return (text.toLowerCase().match(STATUS_TOKEN_PATTERN) ?? []).map((token) => token);
}
