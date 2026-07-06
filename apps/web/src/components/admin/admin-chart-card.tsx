"use client";

import { Card, CardHeader, CardTitle } from "@/components/ui";
import { cn } from "@/lib/utils";

export function AdminChartCard({
  title,
  subtitle,
  children,
  className,
  height = 280,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
  height?: number;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
      </CardHeader>
      <div className="px-4 pb-4" style={{ minHeight: height }}>
        {children}
      </div>
    </Card>
  );
}
