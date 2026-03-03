"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEntity } from "@/contexts/EntityContext";

const NAV_ITEMS = [
  { label: "Dashboard", href: "/", entities: ["quilam", "honeybear"] },
  { label: "Bridge", href: "/bridge", entities: ["quilam"] },
  { label: "Forecast", href: "/forecast", entities: ["quilam"] },
  { label: "Analytics", href: "/analytics", entities: ["quilam"] },
  { label: "Data Quality", href: "/data-quality", entities: ["quilam"] },
  { label: "Search", href: "/search", entities: ["quilam"] },
];

export default function SubNav() {
  const pathname = usePathname();
  const { entity } = useEntity();

  const visibleItems = NAV_ITEMS.filter((item) =>
    item.entities.includes(entity)
  );

  return (
    <nav aria-label="Main navigation" className="bg-slate-900 border-b border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex space-x-1 h-10 items-center">
          {visibleItems.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-slate-700 text-white"
                    : "text-slate-400 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
