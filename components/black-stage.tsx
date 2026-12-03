"use client";

import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function BlackStage({ children, scroll = false }: { children: ReactNode; scroll?: boolean }) {
  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const meta = document.querySelector('meta[name="theme-color"]');
    const previousRoot = root.style.backgroundColor;
    const previousBody = body.style.backgroundColor;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    const previousTheme = meta?.getAttribute("content");
    root.style.backgroundColor = "#000";
    body.style.backgroundColor = "#000";
    if (!scroll) {
      root.style.overflow = "hidden";
      body.style.overflow = "hidden";
    }
    meta?.setAttribute("content", "#000000");
    return () => {
      root.style.backgroundColor = previousRoot;
      body.style.backgroundColor = previousBody;
      root.style.overflow = previousRootOverflow;
      body.style.overflow = previousBodyOverflow;
      if (!meta) return;
      if (previousTheme == null) meta.removeAttribute("content");
      else meta.setAttribute("content", previousTheme);
    };
  }, [scroll]);

  return (
    <div className={cn("fixed inset-0 z-[60] bg-black text-white", scroll ? "overflow-y-auto" : "overflow-hidden")}>
      {children}
    </div>
  );
}
