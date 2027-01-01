"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Popover } from "@base-ui/react/popover";
import { Activity, Archive, Wrench } from "lucide-react";
import { useBackHref } from "@/components/back-nav";
import { Button, buttonVariants } from "@/components/ui/button";
import { logout } from "@/lib/auth-actions";
import { cn } from "@/lib/utils";

export function TopBar({ name }: { name: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const override = useBackHref();
  if (pathname.startsWith("/tools/timers")) return null;
  const back = override.href ?? backHref(pathname);
  const deckReviewing = /^\/decks\/\d+\/review$/.test(pathname) && Boolean(searchParams.get("dir"));
  const finish = override.finish ?? (deckReviewing ? { run: () => {}, disabled: true } : null);

  return (
    <>
      <div className="h-[calc(2.25rem+env(safe-area-inset-top))]" />
      <div className="fixed inset-x-0 top-0 z-50 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-2 bg-background/90 px-2 py-1 backdrop-blur-sm">
          {finish ? (
            <button
              type="button"
              className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "px-2")}
              disabled={finish.disabled}
              onClick={finish.run}
            >
              Закончить
            </button>
          ) : back ? (
            <Link href={back} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "px-2")}>
              Назад
            </Link>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-1">
            <Link
              href="/archive"
              className={cn(buttonVariants({ variant: "ghost", size: "icon" }))}
              aria-label="Архив"
              title="Архив"
            >
              <Archive />
            </Link>
            <Link
              href="/tools/activities"
              className={cn(buttonVariants({ variant: "ghost", size: "icon" }))}
              aria-label="Активности"
              title="Активности"
            >
              <Activity />
            </Link>
            <Link
              href="/tools"
              className={cn(buttonVariants({ variant: "ghost", size: "icon" }))}
              aria-label="Инструменты"
              title="Инструменты"
            >
              <Wrench />
            </Link>
            <Popover.Root>
              <Popover.Trigger className="cursor-pointer rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                {name}
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-[60]">
                  <Popover.Popup className="rounded-xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none">
                    <form action={logout}>
                      <Button type="submit" variant="ghost" size="sm" className="w-full justify-start">
                        Выйти
                      </Button>
                    </form>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          </div>
        </div>
      </div>
    </>
  );
}

function backHref(pathname: string) {
  const nested = pathname.match(/^\/decks\/(\d+)\/.+/);
  if (nested) return `/decks/${nested[1]}`;
  if (pathname.startsWith("/tools/activities/")) return "/tools/activities";
  if (pathname === "/archive") return "/";
  if (pathname === "/tools/activities") return "/";
  if (pathname.startsWith("/tools/")) return "/tools";
  if (pathname !== "/") return "/";
  return null;
}
