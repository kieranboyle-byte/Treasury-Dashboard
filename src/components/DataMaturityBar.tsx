"use client";

interface DataMaturityBarProps {
  phase: 0 | 1 | 2;
  trainingDays: number;
}

const PHASES = [
  { label: "Phase 0", range: "0-30d", min: 0, max: 30, color: "red" },
  { label: "Phase 1", range: "30-60d", min: 30, max: 60, color: "amber" },
  { label: "Phase 2", range: "60+d", min: 60, max: 90, color: "green" },
] as const;

type PhaseColor = "red" | "amber" | "green";

const activeBg: Record<PhaseColor, string> = {
  red: "bg-red-500",
  amber: "bg-amber-500",
  green: "bg-green-500",
};

const inactiveBg: Record<PhaseColor, string> = {
  red: "bg-red-500/20 border border-red-500/30",
  amber: "bg-amber-500/20 border border-amber-500/30",
  green: "bg-green-500/20 border border-green-500/30",
};

const dotColor: Record<PhaseColor, string> = {
  red: "bg-red-400",
  amber: "bg-amber-400",
  green: "bg-green-400",
};

export default function DataMaturityBar({
  phase,
  trainingDays,
}: DataMaturityBarProps) {
  // Clamp training days to a displayable range (0-90 for the bar)
  const maxDisplay = 90;
  const clampedDays = Math.min(trainingDays, maxDisplay);

  // Compute position as a percentage across the full bar
  const positionPct = (clampedDays / maxDisplay) * 100;

  return (
    <div className="space-y-2">
      {/* Bar container */}
      <div className="relative">
        <div className="flex h-3 rounded-full overflow-hidden gap-px">
          {PHASES.map((p, i) => {
            const isActive = phase === i;
            return (
              <div
                key={p.label}
                className={`flex-1 rounded-full ${
                  isActive ? activeBg[p.color] : inactiveBg[p.color]
                }`}
              />
            );
          })}
        </div>

        {/* Current position marker */}
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
          style={{ left: `${positionPct}%` }}
        >
          <div
            className={`w-4 h-4 rounded-full border-2 border-slate-900 shadow-md ${dotColor[PHASES[phase].color]}`}
          />
        </div>
      </div>

      {/* Labels */}
      <div className="flex">
        {PHASES.map((p, i) => (
          <div key={p.label} className="flex-1 text-center">
            <p
              className={`text-xs font-semibold ${
                phase === i ? "text-slate-200" : "text-slate-500"
              }`}
            >
              {p.label}
            </p>
            <p className="text-xs text-slate-500">{p.range}</p>
          </div>
        ))}
      </div>

      {/* Current day indicator */}
      <div className="text-center">
        <span
          className={`text-xs font-medium px-2 py-0.5 rounded ${
            activeBg[PHASES[phase].color]
          } text-white`}
        >
          {trainingDays} days
        </span>
      </div>
    </div>
  );
}
