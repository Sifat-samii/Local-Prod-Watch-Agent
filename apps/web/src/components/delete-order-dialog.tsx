"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, Input, Label } from "@/components/ui";

interface DeleteOrderDialogProps {
  orderId: string;
  folderName: string;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteOrderDialog({
  orderId,
  folderName,
  open,
  onClose,
  onDeleted,
}: DeleteOrderDialogProps) {
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setConfirmText("");
      setError("");
      setDeleting(false);
    }
  }, [open]);

  if (!open) return null;

  async function handleDelete() {
    if (confirmText !== "delete") return;
    setDeleting(true);
    setError("");
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "delete" }),
    });
    const data = await res.json();
    setDeleting(false);
    if (!res.ok) {
      setError(data.error ?? "Failed to delete order");
      return;
    }
    onDeleted();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-order-title"
        className="relative w-full max-w-md card p-6 shadow-elevated animate-slide-up"
      >
        <h2 id="delete-order-title" className="text-lg font-semibold text-danger">
          Delete order
        </h2>
        <p className="mt-2 text-sm text-muted leading-relaxed">
          You are about to permanently delete <strong className="text-foreground">{folderName}</strong> and all
          associated tracking data:
        </p>
        <ul className="mt-3 text-xs text-muted-foreground list-disc list-inside space-y-1">
          <li>Workflow items and file history</li>
          <li>Assignments, flags, and events</li>
          <li>Watch agent registration for this folder</li>
        </ul>
        <p className="mt-3 text-sm text-warning">
          This cannot be undone. Files on disk are not removed.
        </p>
        <div className="mt-4">
          <Label htmlFor="confirm-delete">
            Type <span className="font-mono text-danger">delete</span> to confirm
          </Label>
          <Input
            id="confirm-delete"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="delete"
            autoFocus
            disabled={deleting}
          />
        </div>
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
        <div className="mt-5 flex gap-2 justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={deleting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={handleDelete}
            loading={deleting}
            disabled={confirmText !== "delete"}
          >
            {deleting ? "Deleting…" : "Delete order"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function DeleteOrderButton({
  orderId,
  folderName,
  onDeleted,
}: {
  orderId: string;
  folderName: string;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="p-2 rounded-lg border border-border text-muted-foreground hover:text-danger hover:border-danger/40 hover:bg-danger-muted transition-all duration-150"
        title={`Delete ${folderName}`}
        aria-label={`Delete order ${folderName}`}
      >
        <Trash2 className="w-4 h-4" />
      </button>
      <DeleteOrderDialog
        orderId={orderId}
        folderName={folderName}
        open={open}
        onClose={() => setOpen(false)}
        onDeleted={onDeleted}
      />
    </>
  );
}
