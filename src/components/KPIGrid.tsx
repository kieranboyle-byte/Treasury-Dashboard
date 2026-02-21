"use client";

import { KPICardData } from "@/types";
import KPICard from "./KPICard";

interface KPIGridProps {
  cards: KPICardData[];
  onCardClick?: (card: KPICardData) => void;
}

export default function KPIGrid({ cards, onCardClick }: KPIGridProps) {
  const row1 = cards.slice(0, 6);
  const row2 = cards.slice(6, 9);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {row1.map((card) => (
          <KPICard
            key={card.label}
            {...card}
            onClick={onCardClick ? () => onCardClick(card) : undefined}
          />
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {row2.map((card) => (
          <KPICard
            key={card.label}
            {...card}
            onClick={onCardClick ? () => onCardClick(card) : undefined}
          />
        ))}
      </div>
    </div>
  );
}
