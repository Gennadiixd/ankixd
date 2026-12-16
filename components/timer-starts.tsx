"use client";

import Link from "next/link";
import { useState } from "react";
import { BlackStage } from "@/components/black-stage";
import { CountdownTimer } from "@/components/countdown-timer";
import { cn } from "@/lib/utils";

const PRESETS = [10, 20, 25, 45];

const startClass =
  "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/25 px-4 text-sm hover:bg-white/10";

export function TimerStarts({
  title,
  back,
  onRecord,
  showRunningTitle = false,
}: {
  title: string;
  back: { href: string } | { onBack: () => void };
  onRecord?: (elapsedMs: number) => void | Promise<void>;
  showRunningTitle?: boolean;
}) {
  const [custom, setCustom] = useState("");
  const [active, setActive] = useState<{ minutes: number; id: string } | null>(null);

  function start(minutes: number) {
    setActive({ minutes, id: String(Date.now()) });
  }

  if (active) {
    return (
      <CountdownTimer
        key={active.id}
        minutes={active.minutes}
        start={active.id}
        title={showRunningTitle ? title : undefined}
        onRecord={onRecord}
        onStop={() => setActive(null)}
      />
    );
  }

  const backClass = "self-start px-1 py-2 text-sm text-white/70";

  return (
    <BlackStage scroll>
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {"href" in back ? (
          <Link href={back.href} className={backClass}>
            Назад
          </Link>
        ) : (
          <button type="button" className={cn(backClass, "cursor-pointer")} onClick={back.onBack}>
            Назад
          </button>
        )}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {PRESETS.map((minutes) => (
          <div key={minutes} className="flex items-center justify-between gap-3 rounded-xl border border-white/15 px-4 py-3">
            <span className="text-base">{minutes} мин</span>
            <button type="button" className={startClass} onClick={() => start(minutes)}>
              Старт
            </button>
          </div>
        ))}
        <form
          className="flex items-center gap-2 rounded-xl border border-white/15 px-3 py-3"
          onSubmit={(event) => {
            event.preventDefault();
            const minutes = Number(custom);
            if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
            start(minutes);
          }}
        >
          <input
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            inputMode="numeric"
            min={1}
            max={1440}
            required
            placeholder="Свои минуты"
            aria-label="Свои минуты"
            className="h-10 min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-white/40"
          />
          <button type="submit" className={cn(startClass)}>
            Старт
          </button>
        </form>
      </div>
    </BlackStage>
  );
}
