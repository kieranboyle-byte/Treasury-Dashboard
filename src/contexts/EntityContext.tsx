"use client";

import { createContext, useContext, useState, useMemo, useCallback, ReactNode } from "react";

type Entity = "quilam" | "honeybear";

interface EntityContextType {
  entity: Entity;
  setEntity: (entity: Entity) => void;
  entityLabel: string;
}

const EntityContext = createContext<EntityContextType | undefined>(undefined);

export function EntityProvider({ children }: { children: ReactNode }) {
  const [entity, setEntity] = useState<Entity>("quilam");
  const entityLabel = entity === "quilam" ? "Quilam" : "Honeybear";
  const stableSetEntity = useCallback((e: Entity) => setEntity(e), []);
  const value = useMemo(
    () => ({ entity, setEntity: stableSetEntity, entityLabel }),
    [entity, stableSetEntity, entityLabel]
  );

  return (
    <EntityContext.Provider value={value}>
      {children}
    </EntityContext.Provider>
  );
}

export function useEntity(): EntityContextType {
  const ctx = useContext(EntityContext);
  if (!ctx) throw new Error("useEntity must be used within EntityProvider");
  return ctx;
}
