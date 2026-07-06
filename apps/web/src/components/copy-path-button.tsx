"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./ui-primitives";

const COPIED_RESET_MS = 2000;

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CopyPathButton({
  value,
  disabled,
  className,
  variant = "icon",
  label = "Copy path",
  copiedLabel = "Copied",
  title,
}: {
  value: string;
  disabled?: boolean;
  className?: string;
  variant?: "icon" | "sm" | "default";
  label?: string;
  copiedLabel?: string;
  title?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const handleCopy = useCallback(
    async (event?: React.MouseEvent) => {
      event?.stopPropagation();
      event?.preventDefault();
      if (!value.trim() || disabled) return;
      const ok = await copyTextToClipboard(value);
      if (!ok) return;
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    },
    [value, disabled]
  );

  const isDisabled = disabled || !value.trim();
  const actionLabel = copied ? copiedLabel : (title ?? label);

  if (variant === "icon") {
    return (
      <button
        type="button"
        disabled={isDisabled}
        onClick={(event) => void handleCopy(event)}
        title={actionLabel}
        aria-label={actionLabel}
        className={cn(
          "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors duration-200",
          copied
            ? "border-success/50 bg-success-muted text-success"
            : "border-border/60 bg-background text-muted-foreground hover:border-primary/40 hover:text-primary",
          isDisabled && "cursor-not-allowed opacity-40",
          className
        )}
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      </button>
    );
  }

  if (variant === "sm") {
    return (
      <button
        type="button"
        disabled={isDisabled}
        onClick={(event) => void handleCopy(event)}
        title={actionLabel}
        aria-label={actionLabel}
        className={cn(
          "inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-[11px] font-medium transition-colors duration-200",
          copied
            ? "border-success/50 bg-success-muted text-success"
            : "border-border/60 bg-background text-muted-foreground hover:border-primary/40 hover:text-primary",
          isDisabled && "cursor-not-allowed opacity-40",
          className
        )}
      >
        {copied ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
        {copied ? copiedLabel : label}
      </button>
    );
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      disabled={isDisabled}
      onClick={(event) => void handleCopy(event)}
      className={cn(
        copied && "border-success/50 bg-success-muted text-success hover:bg-success-muted",
        className
      )}
    >
      {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
      {copied ? copiedLabel : label}
    </Button>
  );
}

export function PathWithCopy({
  path,
  className,
  pathClassName,
  copyVariant = "icon",
  multiline = false,
  inline = false,
}: {
  path: string;
  className?: string;
  pathClassName?: string;
  copyVariant?: "icon" | "sm";
  multiline?: boolean;
  inline?: boolean;
}) {
  if (!path.trim()) return null;

  return (
    <div
      className={cn(
        inline ? "inline-flex max-w-full min-w-0 items-center gap-1" : "flex min-w-0 gap-1",
        multiline ? "items-start" : !inline && "items-center",
        className
      )}
    >
      <span
        className={cn(
          "min-w-0 font-mono text-xs leading-5 text-muted-foreground",
          inline || multiline ? "truncate" : "flex-1 truncate",
          multiline && "break-all whitespace-pre-wrap",
          pathClassName
        )}
        title={path}
      >
        {path}
      </span>
      <CopyPathButton
        value={path}
        variant={copyVariant}
        className={cn(multiline && "mt-0.5")}
      />
    </div>
  );
}
