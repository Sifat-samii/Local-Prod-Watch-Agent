type OrderTargetSummary = {
  imageCategory: string | null;
  avgEditMinutes: number;
};

export function OrderTargetBadges({ order }: { order: OrderTargetSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center rounded-lg border border-border/70 bg-background/60 px-2.5 py-1 text-xs font-medium text-foreground">
        Category: {order.imageCategory ?? "-"}
      </span>
      <span className="inline-flex items-center rounded-lg border border-border/70 bg-background/60 px-2.5 py-1 text-xs font-medium text-foreground">
        Target Time: {order.avgEditMinutes} min
      </span>
    </div>
  );
}
