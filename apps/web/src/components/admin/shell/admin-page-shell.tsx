import { cn } from "@/lib/utils";

export function AdminPageShell({
  children,
  className,
  density = "default",
}: {
  children: React.ReactNode;
  className?: string;
  density?: "default" | "compact";
}) {
  return (
    <div
      className={cn(
        "min-w-0",
        density === "compact" ? "space-y-4" : "space-y-5",
        className
      )}
      data-admin-page-shell
    >
      {children}
    </div>
  );
}
