"use client";

import { KPICardData } from "@/types";
import KPICard from "./KPICard";

interface KPIGridProps {
  cards: KPICardData[];
  onCardClick?: (card: KPICardData) => void;
}

/** KPI card layout: first row shows primary metrics, second row shows derived totals */
const CARDS_ROW_1 = 6;
const CARDS_ROW_2_END = 9;

export default function KPIGrid({ cards, onCardClick }: KPIGridProps) {
  const row1 = cards.slice(0, CARDS_ROW_1);
  const row2 = cards.slice(CARDS_ROW_1, CARDS_ROW_2_END);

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
