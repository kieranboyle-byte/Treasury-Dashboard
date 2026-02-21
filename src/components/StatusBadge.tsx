import { CovenantStatus } from "@/types";

const STATUS_STYLES: Record<CovenantStatus, string> = {
  BREACH: "bg-red-900/40 text-red-400 border-red-800",
  TIGHT: "bg-amber-900/40 text-amber-400 border-amber-800",
  OK: "bg-green-900/40 text-green-400 border-green-800",
};

export default function StatusBadge({ status }: { status: CovenantStatus }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
