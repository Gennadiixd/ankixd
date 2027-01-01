"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

type FinishAction = { run: () => void; disabled: boolean } | null;

const BackContext = createContext<{
  href: string | null;
  setHref: (href: string | null) => void;
  finish: FinishAction;
  setFinish: (finish: FinishAction) => void;
}>({
  href: null,
  setHref: () => {},
  finish: null,
  setFinish: () => {},
});

export function BackNavProvider({ children }: { children: ReactNode }) {
  const [href, setHref] = useState<string | null>(null);
  const [finish, setFinish] = useState<FinishAction>(null);
  const value = useMemo(() => ({ href, setHref, finish, setFinish }), [href, finish]);
  return <BackContext.Provider value={value}>{children}</BackContext.Provider>;
}

export function useBackHref() {
  return useContext(BackContext);
}
