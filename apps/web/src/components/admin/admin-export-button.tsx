"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui";
import { downloadCsv, rowsToCsv } from "@/lib/csv-export";

export function AdminExportButton({
  filename,
  headers,
  rows,
  href,
  disabled,
  label = "Export CSV",
}: {
  filename: string;
  headers?: string[];
  rows?: (string | number | null)[][];
  href?: string;
  disabled?: boolean;
  label?: string;
}) {
  const [exporting, setExporting] = useState(false);

  async function handleClick() {
    setExporting(true);
    try {
      if (href) {
        const res = await fetch(href);
        if (!res.ok) return;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(url);
        return;
      }
      if (!headers || !rows) return;
      downloadCsv(filename, rowsToCsv(headers, rows));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      disabled={disabled || exporting || (!href && (!headers || !rows))}
      onClick={() => void handleClick()}
    >
      <Download className="mr-1 h-3.5 w-3.5" />
      {exporting ? "Exporting…" : label}
    </Button>
  );
}
