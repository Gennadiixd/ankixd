"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Wrench } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { logout } from "@/lib/auth-actions";
import { cn } from "@/lib/utils";

export function TopBar({ name }: { name: string }) {
  const pathname = usePathname();
  if (pathname.startsWith("/tools/timers")) return null;
  const back = backHref(pathname);

  return (
    <>
      <div className="h-[calc(2.25rem+env(safe-area-inset-top))]" />
      <div className="fixed inset-x-0 top-0 z-50 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-2 bg-background/90 px-2 py-1 backdrop-blur-sm">
          {back ? (
            <Link href={back} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "px-2")}>
              Назад
            </Link>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-1">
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
            <span className="text-sm text-muted-foreground">{name}</span>
            <form action={logout}>
              <Button type="submit" variant="ghost" size="sm">
                Выйти
              </Button>
            </form>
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
  if (pathname === "/tools/activities") return "/";
  if (pathname.startsWith("/tools/")) return "/tools";
  if (pathname !== "/") return "/";
  return null;
}
