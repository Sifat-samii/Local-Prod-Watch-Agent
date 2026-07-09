function SkeletonBlock({ className = "" }: { className?: string }) {
  return <div className={`rounded-lg bg-muted/20 ${className}`} />;
}

export default function DashboardRouteLoading() {
  return (
    <div className="space-y-5 animate-fade-in" aria-busy="true" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-8 w-56" />
          <SkeletonBlock className="h-4 w-80 max-w-[70vw]" />
        </div>
        <SkeletonBlock className="h-10 w-36" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <SkeletonBlock key={index} className="h-24" />
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-3 rounded-xl border border-border/60 bg-card p-4">
          <SkeletonBlock className="h-7 w-48" />
          {Array.from({ length: 8 }).map((_, index) => (
            <SkeletonBlock key={index} className="h-11 w-full" />
          ))}
        </div>
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="rounded-xl border border-border/60 bg-card p-4 space-y-3">
              <SkeletonBlock className="h-5 w-32" />
              <SkeletonBlock className="h-10 w-full" />
              <SkeletonBlock className="h-10 w-5/6" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
