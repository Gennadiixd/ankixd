"use client";

import { useEffect, useState } from "react";
import { deleteActivityLog, loadActivityReport, updateActivityLog } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Period = "day" | "week" | "month";

type Report = Awaited<ReturnType<typeof loadActivityReport>>;

const PERIODS: { id: Period; label: string }[] = [
  { id: "day", label: "День" },
  { id: "week", label: "Неделя" },
  { id: "month", label: "Месяц" },
];

function startOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function periodRange(period: Period, now = new Date()) {
  const from = startOfDay(now);
  if (period === "week") {
    const day = from.getDay();
    from.setDate(from.getDate() - (day === 0 ? 6 : day - 1));
  }
  if (period === "month") from.setDate(1);
  const to = new Date(from);
  if (period === "day") to.setDate(to.getDate() + 1);
  if (period === "week") to.setDate(to.getDate() + 7);
  if (period === "month") to.setMonth(to.getMonth() + 1);
  return { from: from.toISOString(), to: to.toISOString(), label: rangeLabel(period, from, to) };
}

function rangeLabel(period: Period, from: Date, to: Date) {
  const end = new Date(to);
  end.setDate(end.getDate() - 1);
  const day = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
  if (period === "day") return day.format(from);
  if (period === "week") return `${day.format(from)} – ${day.format(end)}`;
  return new Intl.DateTimeFormat("ru", { month: "long", year: "numeric" }).format(from);
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest} с`;
  if (rest === 0) return `${minutes} мин`;
  return `${minutes} мин ${rest} с`;
}

function toLocalInput(iso: string) {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function ActivityStats() {
  const [period, setPeriod] = useState<Period>("day");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<{ id: number; minutes: string; seconds: string; endedAt: string } | null>(null);
  const range = periodRange(period);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    loadActivityReport(range.from, range.to).then(
      (value) => {
        if (!cancelled) setReport(value);
      },
      (caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Не удалось загрузить статистику");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [range.from, range.to]);

  async function reload() {
    setReport(await loadActivityReport(range.from, range.to));
  }

  async function saveLog(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || pending) return;
    const minutes = Number(editing.minutes);
    const seconds = Number(editing.seconds);
    if (!Number.isInteger(minutes) || minutes < 0 || !Number.isInteger(seconds) || seconds < 0 || seconds > 59) {
      setError("Некорректное время");
      return;
    }
    const total = minutes * 60 + seconds;
    if (total < 1) {
      setError("Время должно быть больше нуля");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await updateActivityLog(editing.id, total, new Date(editing.endedAt).toISOString());
      setEditing(null);
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить запись");
    } finally {
      setPending(false);
    }
  }

  async function removeLog(id: number) {
    if (pending) return;
    if (!window.confirm("Удалить эту запись времени?")) return;
    setPending(true);
    setError(null);
    try {
      await deleteActivityLog(id);
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось удалить запись");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-2">
        {PERIODS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={cn(
              "h-10 cursor-pointer rounded-lg border text-sm",
              period === item.id ? "border-foreground bg-foreground text-background" : "border-foreground/15",
            )}
            onClick={() => setPeriod(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{range.label}</p>
      {error ? <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      {report && report.totals.length === 0 ? <p className="text-sm text-muted-foreground">За этот период записей нет.</p> : null}
      {report && report.totals.length > 0 ? (
        <div className="flex flex-col gap-2">
          {report.totals.map((item) => {
            const logs = report.logs.filter((log) => log.activityId === item.id);
            const several = logs.length > 1;
            return (
              <div key={item.id} className="rounded-xl bg-card ring-1 ring-foreground/10">
                <div className="flex items-baseline justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block font-medium">{item.name}</span>
                    {item.deleted ? <span className="text-xs text-muted-foreground">удалена</span> : null}
                  </span>
                  <span className="shrink-0 tabular-nums">{formatDuration(item.seconds)}</span>
                </div>
                {logs.map((log) =>
                  editing?.id === log.id ? (
                    <form key={log.id} className="flex flex-col gap-2 border-t border-foreground/10 px-4 py-3" onSubmit={(event) => void saveLog(event)}>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          inputMode="numeric"
                          aria-label="Минуты"
                          placeholder="Минуты"
                          value={editing.minutes}
                          onChange={(event) => setEditing({ ...editing, minutes: event.target.value })}
                          className="h-10"
                        />
                        <Input
                          inputMode="numeric"
                          aria-label="Секунды"
                          placeholder="Секунды"
                          value={editing.seconds}
                          onChange={(event) => setEditing({ ...editing, seconds: event.target.value })}
                          className="h-10"
                        />
                      </div>
                      <Input
                        type="datetime-local"
                        aria-label="Когда"
                        value={editing.endedAt}
                        onChange={(event) => setEditing({ ...editing, endedAt: event.target.value })}
                        className="h-10"
                        required
                      />
                      <div className="flex gap-2">
                        <Button type="submit" className="h-10" disabled={pending}>
                          Сохранить
                        </Button>
                        <Button type="button" variant="outline" className="h-10" onClick={() => setEditing(null)}>
                          Отмена
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div key={log.id} className="flex items-center justify-between gap-3 border-t border-foreground/10 px-4 py-3">
                      <p className="min-w-0 text-sm text-muted-foreground">
                        {formatWhen(log.endedAt)}
                        {several ? ` · ${formatDuration(log.seconds)}` : ""}
                      </p>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          className="cursor-pointer text-sm text-muted-foreground"
                          onClick={() =>
                            setEditing({
                              id: log.id,
                              minutes: String(Math.floor(log.seconds / 60)),
                              seconds: String(log.seconds % 60),
                              endedAt: toLocalInput(log.endedAt),
                            })
                          }
                        >
                          Изменить
                        </button>
                        <button type="button" className="cursor-pointer text-sm text-destructive" onClick={() => void removeLog(log.id)}>
                          Удалить
                        </button>
                      </div>
                    </div>
                  ),
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
