"use client";

import { useState, useId } from "react";

interface CollapsiblePanelProps {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

export default function CollapsiblePanel({
  title,
  defaultOpen = true,
  children,
}: CollapsiblePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full px-4 py-3 cursor-pointer flex items-center justify-between"
      >
        <span className="text-sm font-semibold text-slate-200">{title}</span>
        <span className="text-slate-400 text-sm select-none" aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
      </button>

      {open && <div id={panelId} role="region" aria-label={title} className="px-4 pb-4">{children}</div>}
    </div>
  );
}
