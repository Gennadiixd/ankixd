"use client";

import Link from "next/link";
import { useState } from "react";
import { Play, Plus } from "lucide-react";
import { BlackStage } from "@/components/black-stage";
import { CountUpTimer } from "@/components/count-up-timer";
import { CountdownTimer } from "@/components/countdown-timer";
import { cn } from "@/lib/utils";

const PRESETS = [10, 20, 25, 45];

const playClass =
  "inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-white/25 hover:bg-white/10";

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
  const [customOpen, setCustomOpen] = useState(false);
  const [active, setActive] = useState<{ kind: "down"; minutes: number; id: string } | { kind: "up"; id: string } | null>(null);

  function start(minutes: number) {
    setCustomOpen(false);
    setActive({ kind: "down", minutes, id: String(Date.now()) });
  }

  function startUp() {
    setCustomOpen(false);
    setActive({ kind: "up", id: String(Date.now()) });
  }

  if (active?.kind === "up") {
    return (
      <CountUpTimer
        key={active.id}
        start={active.id}
        title={showRunningTitle ? title : "Прямой таймер"}
        onRecord={onRecord}
        onStop={() => setActive(null)}
      />
    );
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
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col gap-4 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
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
        <button
          type="button"
          className="flex h-14 cursor-pointer items-center justify-between rounded-xl border border-white/15 px-4 hover:bg-white/10"
          aria-label="Старт прямого таймера"
          onClick={startUp}
        >
          <span className="text-left">
            <span className="block text-base font-medium">Прямой таймер</span>
            <span className="block text-xs text-white/50">Счётчик времени</span>
          </span>
          <span className={playClass} aria-hidden>
            <Play className="size-4 fill-current" />
          </span>
        </button>
        <div className="grid grid-cols-4 gap-2">
          {PRESETS.map((minutes) => (
            <div key={minutes} className="flex flex-col items-center gap-3 rounded-xl border border-white/15 px-2 py-3">
              <span className="text-2xl leading-none font-medium tabular-nums">{minutes}</span>
              <span className="-mt-2 text-xs text-white/50">мин</span>
              <button type="button" className={playClass} aria-label={`Старт ${minutes} мин`} onClick={() => start(minutes)}>
                <Play className="size-4 fill-current" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="col-span-4 flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/25 text-sm text-white/80 hover:bg-white/10"
            onClick={() => setCustomOpen(true)}
          >
            <Plus className="size-4" />
            Своё время
          </button>
        </div>
      </div>
      {customOpen ? (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/70 px-4">
          <form
            className="flex w-full max-w-xs flex-col gap-3 rounded-xl bg-zinc-900 p-4 ring-1 ring-white/15"
            onSubmit={(event) => {
              event.preventDefault();
              const minutes = Number(custom);
              if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
              start(minutes);
            }}
          >
            <p className="text-base font-medium">Сколько минут</p>
            <input
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
              inputMode="numeric"
              min={1}
              max={1440}
              required
              autoFocus
              placeholder="Минуты"
              aria-label="Свои минуты"
              className="h-10 rounded-lg border border-white/20 bg-transparent px-3 text-base outline-none placeholder:text-white/40"
            />
            <div className="flex gap-2">
              <button type="submit" className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center rounded-lg border border-white/25 text-sm hover:bg-white/10">
                Старт
              </button>
              <button
                type="button"
                className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center rounded-lg text-sm text-white/70 hover:bg-white/10"
                onClick={() => setCustomOpen(false)}
              >
                Отмена
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </BlackStage>
  );
}
