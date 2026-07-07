export interface WatchEntry {
  orderId: string;
  orderPath: string;
}

export interface PendingUnlink {
  fromPath: string;
  fileName: string;
  orderId: string;
  isDesigner: boolean;
  fileSize?: number;
}
