"use client";

import { useEffect, useRef, useState } from "react";
import { BlackStage } from "@/components/black-stage";

const controlClass =
  "inline-flex h-12 flex-1 cursor-pointer items-center justify-center rounded-lg border border-white/25 text-base hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40";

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

function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(hours)}:${pad(minutes)}`;
}

export function CountUpTimer({
  start,
  title,
  onStop,
  onRecord,
}: {
  start: string;
  title?: string;
  onStop: () => void;
  onRecord?: (elapsedMs: number) => void | Promise<void>;
}) {
  const elapsedRef = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const recorded = useRef(false);
  const onRecordRef = useRef(onRecord);
  onRecordRef.current = onRecord;
  const startSeen = useRef(start);
  if (startSeen.current !== start) {
    startSeen.current = start;
    elapsedRef.current = 0;
    recorded.current = false;
    setElapsed(0);
    setRunning(true);
    setSaveError(null);
  }

  async function record() {
    const save = onRecordRef.current;
    if (!save || recorded.current) return;
    recorded.current = true;
    setSaveError(null);
    try {
      await save(elapsedRef.current);
    } catch (error) {
      recorded.current = false;
      setSaveError(error instanceof Error ? error.message : "Не удалось записать время");
      throw error;
    }
  }

  useEffect(() => {
    if (!running) return;
    const sentinel = holdScreenAwake();
    return () => sentinel.release();
  }, [running]);

  useEffect(() => {
    if (!running) return;
    const origin = Date.now() - elapsedRef.current;
    const timer = window.setInterval(() => {
      const next = Date.now() - origin;
      elapsedRef.current = next;
      setElapsed(next);
    }, 250);
    return () => window.clearInterval(timer);
  }, [running]);

  return (
    <BlackStage>
      <div className="relative z-10 flex h-full min-h-0 flex-col px-6 pt-[env(safe-area-inset-top)] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {title ? <h1 className="pt-3 text-center text-lg font-medium text-white/80">{title}</h1> : null}
        <div className="flex flex-1 items-center justify-center">
          <p className="text-[min(22vw,6.5rem)] leading-none font-medium tabular-nums">{formatElapsed(elapsed)}</p>
        </div>
        {saveError ? <p className="pb-3 text-center text-sm text-white/70">{saveError}</p> : null}
        <div className="flex gap-3">
          <button type="button" className={controlClass} onClick={() => setRunning((value) => !value)}>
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
