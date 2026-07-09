import { cn } from "@/lib/utils";
import { Loader2, Star } from "lucide-react";

export function PageHeader({
  title,
  description,
  children,
  badge,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-2 animate-fade-in">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          {badge}
        </div>
        {description && (
          <p className="text-muted text-sm mt-1.5 max-w-2xl leading-relaxed">{description}</p>
        )}
      </div>
      {children && <div className="flex items-center gap-2 shrink-0">{children}</div>}
    </div>
  );
}

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("card p-5 animate-slide-up", className)} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex items-center justify-between mb-4", className)}>
      {children}
    </div>
  );
}

export function CardTitle({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <h2 className={cn("text-base font-semibold text-foreground", className)}>{children}</h2>
  );
}

export function Label({
  className,
  children,
  hint,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement> & { hint?: string }) {
  return (
    <div className="mb-1.5">
      <label className={cn("block text-sm font-medium text-foreground/90", className)} {...props}>
        {children}
      </label>
      {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn("input-base", className)} {...props} />;
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "default" | "sm";

export function Button({
  variant = "primary",
  size = "default",
  className,
  loading,
  children,
  disabled,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}) {
  const variants: Record<ButtonVariant, string> = {
    primary: "btn-primary",
    secondary: "btn-secondary",
    ghost: "btn-ghost",
    danger: "btn-danger",
  };

  return (
    <button
      className={cn(variants[variant], size === "sm" && "btn-sm", className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function SuccessAlert({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2.5 p-3.5 border border-success/30 bg-success-muted rounded-lg text-success text-sm animate-slide-up">
      <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-success shrink-0" />
      {message}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("w-5 h-5 animate-spin text-primary", className)} />;
}

export function PriorityToggle({
  checked,
  onChange,
  disabled = false,
  label = "Priority",
  size = "default",
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  size?: "default" | "sm";
  className?: string;
}) {
  const compact = size === "sm";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "inline-flex items-center rounded-lg border font-medium transition-colors",
        compact ? "h-9 gap-2 px-2.5 text-xs" : "gap-3 px-3 py-2 text-sm",
        checked
          ? "border-warning/40 bg-warning-muted text-warning"
          : "border-border/60 bg-card text-muted-foreground hover:border-border hover:text-foreground",
        disabled && "opacity-60 cursor-not-allowed hover:text-muted-foreground hover:border-border/60",
        className
      )}
    >
      <span
        className={cn(
          "relative inline-flex shrink-0 rounded-full transition-colors",
          compact ? "h-4 w-7" : "h-5 w-9",
          checked ? "bg-warning" : "bg-border"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 rounded-full bg-white shadow-sm transition-transform",
            compact ? "h-3 w-3" : "h-4 w-4",
            checked && (compact ? "translate-x-3" : "translate-x-4")
          )}
        />
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Star className={cn(compact ? "h-3 w-3" : "h-3.5 w-3.5", checked ? "fill-current" : "opacity-50")} />
        {label}
      </span>
    </button>
  );
}
