"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

const WorkspaceContext = createContext<Map<string, unknown> | null>(null);

export function ReceptionWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const values = useRef(new Map<string, unknown>());
  return <WorkspaceContext.Provider value={values.current}>{children}</WorkspaceContext.Provider>;
}

/** In-memory filters belong to the mounted, authenticated receptionist workspace. */
export function useWorkspaceValue<T>(key: string, initial: T, explicit = false) {
  const values = useContext(WorkspaceContext);
  const [value, setValue] = useState<T>(() => !explicit && values?.has(key) ? values.get(key) as T : initial);
  useEffect(() => { values?.set(key, value); }, [key, value, values]);
  return [value, setValue] as const;
}
