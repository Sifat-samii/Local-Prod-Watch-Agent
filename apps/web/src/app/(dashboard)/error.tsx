"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";

export default function DashboardError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-[420px] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <AlertTriangle className="mx-auto h-9 w-9 text-amber-600" aria-hidden />
        <h1 className="mt-4 text-lg font-semibold text-foreground">This page could not be loaded</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your current data is unchanged. Retry the page when the connection is ready.
        </p>
        <Button className="mt-5" onClick={reset}>
          <RotateCcw className="h-4 w-4" aria-hidden />
          Retry
        </Button>
      </div>
    </div>
  );
}
