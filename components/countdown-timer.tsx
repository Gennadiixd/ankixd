"use client";

import { useEffect, useRef, useState } from "react";
import { BlackStage } from "@/components/black-stage";
import { cn } from "@/lib/utils";

const controlClass =
  "inline-flex h-12 flex-1 cursor-pointer items-center justify-center rounded-lg border border-white/25 text-base hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40";

const washCss = `
.timer-wash-layer { opacity: 0; overflow: hidden; background: oklch(0.24 0.02 250); transition: opacity 3.5s ease; }
.timer-wash-layer.is-done { opacity: 1; }
.timer-wash { position: absolute; inset: -35%; filter: blur(64px); will-change: transform; animation: timer-wash 27.5s linear infinite; }
.timer-wash-a {
  background:
    radial-gradient(circle at 28% 36%, oklch(0.46 0.06 235) 0%, transparent 54%),
    radial-gradient(circle at 74% 60%, oklch(0.44 0.055 155) 0%, transparent 52%),
    radial-gradient(circle at 46% 80%, oklch(0.43 0.05 35) 0%, transparent 48%);
}
.timer-wash-b {
  animation-name: timer-wash-b;
  animation-duration: 37.5s;
  background:
    radial-gradient(circle at 66% 26%, oklch(0.45 0.055 285) 0%, transparent 52%),
    radial-gradient(circle at 20% 70%, oklch(0.44 0.05 95) 0%, transparent 50%);
}
@keyframes timer-wash {
  0% { transform: translate3d(-8%, -6%, 0) scale(1); }
  25% { transform: translate3d(4%, -8%, 0) scale(1.05); }
  50% { transform: translate3d(10%, 8%, 0) scale(1.1); }
  75% { transform: translate3d(-6%, 7%, 0) scale(1.04); }
  100% { transform: translate3d(-8%, -6%, 0) scale(1); }
}
@keyframes timer-wash-b {
  0% { transform: translate3d(8%, 5%, 0) scale(1.02); }
  25% { transform: translate3d(-5%, 8%, 0) scale(1.08); }
  50% { transform: translate3d(-9%, -6%, 0) scale(1); }
  75% { transform: translate3d(6%, -7%, 0) scale(1.06); }
  100% { transform: translate3d(8%, 5%, 0) scale(1.02); }
}
@media (prefers-reduced-motion: reduce) {
  .timer-wash { animation: none; }
}
`;

function holdScreenAwake() {
  let released = false;
  let lock: WakeLockSentinel | null = null;

  async function acquire() {
    if (released || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
    try {
      const next = await navigator.wakeLock.request("screen");
      if (released) {
        void next.release().catch(() => {});
        return;
      }
      lock = next;
    } catch {
      lock = null;
    }
  }

  function onVisible() {
    if (document.visibilityState === "visible") void acquire();
  }

  void acquire();
  document.addEventListener("visibilitychange", onVisible);

  return {
    release() {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => {});
      lock = null;
    },
  };
}

export function CountdownTimer({
  minutes,
  start,
  title,
  onStop,
  onRecord,
}: {
  minutes: number;
  start: string;
  title?: string;
  onStop: () => void;
  onRecord?: (elapsedMs: number) => void | Promise<void>;
}) {
  const total = minutes * 60_000;
  const remainingRef = useRef(total);
  const [remaining, setRemaining] = useState(total);
  const [running, setRunning] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const recorded = useRef(false);
  const onRecordRef = useRef(onRecord);
  onRecordRef.current = onRecord;
  const startSeen = useRef(start);
  if (startSeen.current !== start) {
    startSeen.current = start;
    remainingRef.current = total;
    recorded.current = false;
    setRemaining(total);
    setRunning(true);
    setSaveError(null);
  }
  const done = remaining <= 0;

  async function record() {
    const save = onRecordRef.current;
    if (!save || recorded.current) return;
    recorded.current = true;
    setSaveError(null);
    try {
      await save(Math.max(0, total - remainingRef.current));
    } catch (error) {
      recorded.current = false;
      setSaveError(error instanceof Error ? error.message : "Не удалось записать время");
      throw error;
    }
  }

  useEffect(() => {
    if (!running && !done) return;
    const sentinel = holdScreenAwake();
    return () => sentinel.release();
  }, [running, done]);

  useEffect(() => {
    if (!done) return;
    void record().catch(() => {});
  }, [done]);

  useEffect(() => {
    if (!running || remainingRef.current <= 0) return;
    const end = Date.now() + remainingRef.current;
    const timer = window.setInterval(() => {
      const next = Math.max(0, end - Date.now());
      remainingRef.current = next;
      setRemaining(next);
      if (next <= 0) setRunning(false);
    }, 250);
    return () => window.clearInterval(timer);
  }, [running]);

  return (
    <BlackStage>
      <style>{washCss}</style>
      <div className={cn("timer-wash-layer pointer-events-none absolute inset-0", done && "is-done")} aria-hidden>
        <div className="timer-wash timer-wash-a" />
        <div className="timer-wash timer-wash-b" />
      </div>
      <div className="relative z-10 flex h-full min-h-0 flex-col px-6 pt-[env(safe-area-inset-top)] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {title ? <h1 className="pt-3 text-center text-lg font-medium text-white/80">{title}</h1> : null}
        <div className="flex flex-1 items-center justify-center">
          <p className="text-[min(42vw,11rem)] leading-none font-medium tabular-nums">{Math.ceil(remaining / 60_000)}</p>
        </div>
        {saveError ? <p className="pb-3 text-center text-sm text-white/70">{saveError}</p> : null}
        <div className="flex gap-3">
          <button type="button" className={controlClass} disabled={done} onClick={() => setRunning((value) => !value)}>
            {running ? "Пауза" : "Продолжить"}
          </button>
          <button
            type="button"
            className={controlClass}
            onClick={() => {
              void record()
                .then(onStop)
                .catch(() => {});
            }}
          >
            Стоп
          </button>
        </div>
      </div>
    </BlackStage>
  );
}
