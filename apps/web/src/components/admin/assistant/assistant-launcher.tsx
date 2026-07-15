"use client";

import dynamic from "next/dynamic";
import { Suspense, useState } from "react";
import { MessageSquare } from "lucide-react";

const AssistantDrawer = dynamic(
  () => import("./assistant-drawer").then((mod) => mod.AssistantDrawer),
  { ssr: false }
);

export function AssistantLauncher() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-label="Open Admin Assistant"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="group fixed bottom-5 right-5 z-40 flex h-12 items-center gap-2.5 rounded-full border border-white/10 bg-slate-900 px-4 text-sm font-semibold text-white shadow-[0_12px_40px_-12px_rgba(15,23,42,0.65)] transition-all hover:-translate-y-0.5 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-white">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden />
        </span>
        <span className="hidden sm:inline">Assistant</span>
      </button>

      {open ? (
        <Suspense fallback={null}>
          <AssistantDrawer onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
