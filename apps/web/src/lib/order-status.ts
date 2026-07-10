export const CLOSED_ORDER_STATUSES = ["ready_to_upload", "uploaded"];

export function isClosedOrderStatus(status: string): boolean {
  return CLOSED_ORDER_STATUSES.includes(status);
}
