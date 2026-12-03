import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import Loading from "@/app/loading";
import { BlackStage } from "@/components/black-stage";
import { requireUser } from "@/lib/auth";
import { cn } from "@/lib/utils";

const PRESETS = [10, 20, 45];

const startClass =
  "inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/25 px-4 text-sm hover:bg-white/10";

export default function TimersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TimersBody />
    </Suspense>
  );
}

async function TimersBody() {
  await connection();
  await requireUser();

  return (
    <BlackStage scroll>
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <Link href="/tools" className="self-start px-1 py-2 text-sm text-white/70">
          Назад
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Таймеры</h1>
        {PRESETS.map((minutes) => (
          <div key={minutes} className="flex items-center justify-between gap-3 rounded-xl border border-white/15 px-4 py-3">
            <span className="text-base">{minutes} мин</span>
            <Link href={`/tools/timers/run?minutes=${minutes}`} className={startClass}>
              Старт
            </Link>
          </div>
        ))}
        <form action="/tools/timers/run" className="flex items-center gap-2 rounded-xl border border-white/15 px-3 py-3">
          <input
            name="minutes"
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
