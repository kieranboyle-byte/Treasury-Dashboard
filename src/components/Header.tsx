"use client";

import { useEntity } from "@/contexts/EntityContext";

const ENTITIES = [
  { key: "quilam" as const, label: "Quilam" },
  { key: "honeybear" as const, label: "Honeybear" },
];

export default function Header() {
  const { entity, setEntity } = useEntity();

  return (
    <header className="bg-slate-900 text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center h-14">
          <nav aria-label="Entity selector" aria-orientation="horizontal" className="flex items-center gap-1 bg-slate-800 rounded-md p-0.5" role="tablist">
            {ENTITIES.map((e) => (
              <button
                key={e.key}
                role="tab"
                aria-selected={entity === e.key}
                aria-label={`Switch to ${e.label}`}
                onClick={() => setEntity(e.key)}
                className={`px-4 py-1.5 rounded text-sm font-medium transition-colors ${
                  entity === e.key
                    ? "bg-slate-700 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {e.label}
              </button>
            ))}
          </nav>
        </div>
      </div>
    </header>
  );
}
