"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

const BackContext = createContext<{
  href: string | null;
  setHref: (href: string | null) => void;
}>({
  href: null,
  setHref: () => {},
});

export function BackNavProvider({ children }: { children: ReactNode }) {
  const [href, setHref] = useState<string | null>(null);
  const value = useMemo(() => ({ href, setHref }), [href]);
  return <BackContext.Provider value={value}>{children}</BackContext.Provider>;
}

export function useBackHref() {
  return useContext(BackContext);
}
