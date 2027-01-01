"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { deleteActivityLog, loadActivityGoalHistory, loadActivityReport, logActivityTime, updateActivityLog } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { endedAtOnLocalDate, localDateInput } from "@/lib/format";
import { cn } from "@/lib/utils";

type Period = "day" | "week" | "month";

type Report = Awaited<ReturnType<typeof loadActivityReport>>;
type GoalHistory = Awaited<ReturnType<typeof loadActivityGoalHistory>>;

function startOfWeek(date: Date) {
  const next = startOfDay(date);
  const day = next.getDay();
  next.setDate(next.getDate() - (day === 0 ? 6 : day - 1));
  return next;
}

function sumLogs(logs: GoalHistory["logs"], activityId: number, from: number, to: number) {
  return logs.reduce((total, log) => {
    if (log.activityId !== activityId) return total;
    const at = new Date(log.endedAt).getTime();
    return at >= from && at < to ? total + log.seconds : total;
  }, 0);
}

function goalLabel(seconds: number, target: number, period: Period) {
  const reached = seconds >= target ? "цель 100% взята" : "цель 100% не взята";
  const when = period === "day" ? " за неделю" : "";
  return `${reached}${when} · 100% (${formatTotal(target)})`;
}

function weekHits(logs: GoalHistory["logs"], activity: GoalHistory["activities"][number], from: number, to: number) {
  const own = logs.filter((log) => log.activityId === activity.id);
  if (own.length === 0) return { weeks: 0, min: 0, target: 0, max: 0 };
  const firstWeek = startOfWeek(new Date(Math.min(...own.map((log) => new Date(log.endedAt).getTime())))).getTime();
  const nowWeek = startOfWeek(new Date()).getTime();
  let weeks = 0;
  let min = 0;
  let target = 0;
  let max = 0;
  for (let cursor = startOfWeek(new Date(from)); cursor.getTime() < to; cursor.setDate(cursor.getDate() + 7)) {
    const weekFrom = cursor.getTime();
    const weekTo = new Date(cursor);
    weekTo.setDate(weekTo.getDate() + 7);
    if (weekFrom < firstWeek || weekTo.getTime() <= from || weekFrom > Date.now()) continue;
    const sum = sumLogs(logs, activity.id, weekFrom, weekTo.getTime());
    const hitMin = sum >= activity.goal.min;
    if (weekFrom === nowWeek && !hitMin) continue;
    weeks += 1;
    if (hitMin) min += 1;
    if (sum >= activity.goal.target) target += 1;
    if (sum >= activity.goal.max) max += 1;
  }
  return { weeks, min, target, max };
}

function periodSummary(report: Report, history: GoalHistory, period: Period, range: { from: string; to: string }) {
  const from = new Date(range.from).getTime();
  const to = new Date(range.to).getTime();
  const total = report.totals.reduce((sum, item) => sum + item.seconds, 0);
  const rows = new Map<number, { id: number; name: string; deleted: boolean; seconds: number; goal: string | null }>();
  for (const item of report.totals) {
    rows.set(item.id, { id: item.id, name: item.name, deleted: item.deleted, seconds: item.seconds, goal: null });
  }
  for (const activity of history.activities) {
    const seconds = sumLogs(history.logs, activity.id, from, to);
    if (activity.deleted && seconds === 0) continue;
    let goal: string;
    if (period === "month") {
      const hits = weekHits(history.logs, activity, from, to);
      goal = hits.weeks === 0 ? "нет недель" : `min ${hits.min} · 100% ${hits.target} · max ${hits.max} · из ${hits.weeks} нед.`;
    } else {
      const weekFrom = startOfWeek(new Date(from)).getTime();
      const weekTo = new Date(weekFrom);
      weekTo.setDate(weekTo.getDate() + 7);
      const weekSeconds = period === "week" ? seconds : sumLogs(history.logs, activity.id, weekFrom, weekTo.getTime());
      goal = goalLabel(weekSeconds, activity.goal.target, period);
    }
    const current = rows.get(activity.id);
    rows.set(activity.id, {
      id: activity.id,
      name: activity.name,
      deleted: activity.deleted,
      seconds: current?.seconds ?? seconds,
      goal,
    });
  }
  return {
    total,
    rows: [...rows.values()].sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name, "ru")),
  };
}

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

function monthValue(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

function monthDate(value: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return startOfDay(new Date());
  return new Date(Number(match[1]), Number(match[2]) - 1, 1);
}

function monthOptions(logs: { endedAt: string }[] | undefined, now = new Date()) {
  const end = new Date(now.getFullYear(), now.getMonth(), 1);
  let start = new Date(end);
  if (logs && logs.length > 0) {
    const first = new Date(Math.min(...logs.map((log) => new Date(log.endedAt).getTime())));
    start = new Date(first.getFullYear(), first.getMonth(), 1);
  }
  const label = new Intl.DateTimeFormat("ru", { month: "long", year: "numeric" });
  const options: { value: string; label: string }[] = [];
  for (let cursor = new Date(end); cursor.getTime() >= start.getTime(); cursor.setMonth(cursor.getMonth() - 1)) {
    options.push({ value: monthValue(cursor), label: label.format(cursor) });
  }
  return options;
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
  const total = Math.max(0, Math.round(seconds));
  if (total > 0 && total < 60) return "меньше минуты";
  return `${Math.floor(total / 60)} мин`;
}

function formatTotal(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return formatDuration(seconds);
  if (minutes === 0) return `${hours} ч`;
  return `${hours} ч ${minutes} мин`;
}

function toLocalInput(iso: string) {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatWhen(iso: string) {
  return new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

function collapsedRows(logs: Report["logs"], period: Period, range: { from: string; to: string }) {
  if (period === "day") return null;
  const from = new Date(range.from);
  const to = new Date(range.to).getTime();
  const dayLabel = new Intl.DateTimeFormat("ru", { weekday: "short", day: "numeric", month: "short" });
  const weekDay = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });
  const rows: { key: string; label: string; seconds: number }[] = [];
  if (period === "week") {
    for (let cursor = startOfDay(from); cursor.getTime() < to; cursor.setDate(cursor.getDate() + 1)) {
      const start = cursor.getTime();
      const end = new Date(cursor);
      end.setDate(end.getDate() + 1);
      rows.push({
        key: cursor.toISOString(),
        label: dayLabel.format(cursor),
        seconds: logs.reduce((sum, log) => {
          const at = new Date(log.endedAt).getTime();
          return at >= start && at < end.getTime() ? sum + log.seconds : sum;
        }, 0),
      });
    }
    return rows.filter((row) => row.seconds > 0);
  }
  for (let cursor = startOfWeek(from); cursor.getTime() < to; cursor.setDate(cursor.getDate() + 7)) {
    const weekFrom = Math.max(cursor.getTime(), from.getTime());
    const weekEnd = new Date(cursor);
    weekEnd.setDate(weekEnd.getDate() + 7);
    const weekTo = Math.min(weekEnd.getTime(), to);
    const last = new Date(weekTo);
    last.setDate(last.getDate() - 1);
    rows.push({
      key: cursor.toISOString(),
      label: `${weekDay.format(new Date(weekFrom))} – ${weekDay.format(last)}`,
      seconds: logs.reduce((sum, log) => {
        const at = new Date(log.endedAt).getTime();
        return at >= weekFrom && at < weekTo ? sum + log.seconds : sum;
      }, 0),
    });
  }
  return rows.filter((row) => row.seconds > 0);
}

export function ActivityStats() {
  const [period, setPeriod] = useState<Period>("day");
  const [month, setMonth] = useState(() => monthValue(new Date()));
  const [report, setReport] = useState<Report | null>(null);
  const [history, setHistory] = useState<GoalHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<{ id: number; minutes: string; endedAt: string } | null>(null);
  const [adding, setAdding] = useState<{ id: number; name: string; minutes: string; date: string } | null>(null);
  const range = periodRange(period, period === "month" ? monthDate(month) : new Date());
  const months = monthOptions(history?.logs);
  const summary = report && history ? periodSummary(report, history, period, range) : null;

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

  useEffect(() => {
    let cancelled = false;
    loadActivityGoalHistory().then(
      (value) => {
        if (!cancelled) setHistory(value);
      },
      (caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Не удалось загрузить цели");
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function reload() {
    setReport(await loadActivityReport(range.from, range.to));
    setHistory(await loadActivityGoalHistory());
  }

  async function saveLog(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || pending) return;
    const minutes = Number(editing.minutes);
    if (!Number.isInteger(minutes) || minutes < 1) {
      setError("Время должно быть больше нуля");
      return;
    }
    const total = minutes * 60;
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

  async function addTime(event: React.FormEvent) {
    event.preventDefault();
    if (!adding || pending) return;
    const minutes = Number(adding.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
      setError("Введите минуты от 1 до 1440");
      return;
    }
    let endedAt: string;
    try {
      endedAt = endedAtOnLocalDate(adding.date);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Некорректная дата");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await logActivityTime(adding.id, minutes * 60, endedAt);
      setAdding(null);
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось добавить время");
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
      {period === "month" ? (
        <select
          aria-label="Месяц"
          className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          value={months.some((item) => item.value === month) ? month : (months[0]?.value ?? month)}
          onChange={(event) => setMonth(event.target.value)}
        >
          {months.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-sm text-muted-foreground">{range.label}</p>
      )}
      {error ? <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      {summary ? <PeriodSummary summary={summary} onAdd={(id, name) => setAdding({ id, name, minutes: "", date: localDateInput() })} /> : null}
      {report && report.totals.length === 0 ? <p className="text-sm text-muted-foreground">За этот период записей нет.</p> : null}
      {report && report.totals.length > 0 ? (
        <div className="flex flex-col gap-2">
          {report.totals.map((item) => {
            const logs = report.logs.filter((log) => log.activityId === item.id);
            const several = logs.length > 1;
            const buckets = collapsedRows(logs, period, range);
            const goal = summary?.rows.find((row) => row.id === item.id)?.goal ?? null;
            return (
              <div key={item.id} className="rounded-xl bg-card ring-1 ring-foreground/10">
                <div className="flex items-baseline justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block font-medium">{item.name}</span>
                    {item.deleted ? <span className="text-xs text-muted-foreground">удалена</span> : null}
                    {goal ? <span className="block text-sm text-muted-foreground">{goal}</span> : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums">{formatDuration(item.seconds)}</span>
                    {item.deleted ? null : (
                      <button
                        type="button"
                        className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label={`Добавить время ${item.name}`}
                        onClick={() => setAdding({ id: item.id, name: item.name, minutes: "", date: localDateInput() })}
                      >
                        <Plus className="size-4" />
                      </button>
                    )}
                  </span>
                </div>
                {buckets
                  ? buckets.map((bucket) => (
                      <div key={bucket.key} className="flex items-center justify-between gap-3 border-t border-foreground/10 px-4 py-3">
                        <p className="min-w-0 text-sm text-muted-foreground">{bucket.label}</p>
                        <span className="tabular-nums text-sm">{formatTotal(bucket.seconds)}</span>
                      </div>
                    ))
                  : logs.map((log) =>
                  editing?.id === log.id ? (
                    <form key={log.id} className="flex flex-col gap-2 border-t border-foreground/10 px-4 py-3" onSubmit={(event) => void saveLog(event)}>
                      <Input
                        inputMode="numeric"
                        aria-label="Минуты"
                        placeholder="Минуты"
                        value={editing.minutes}
                        onChange={(event) => setEditing({ ...editing, minutes: event.target.value })}
                        className="h-10"
                      />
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
                              minutes: String(Math.max(1, Math.round(log.seconds / 60))),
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
      <Dialog open={adding != null} onOpenChange={(open) => !open && setAdding(null)}>
        <DialogContent>
          <DialogTitle>{adding ? `Добавить время · ${adding.name}` : "Добавить время"}</DialogTitle>
          <form className="mt-3 flex flex-col gap-3" onSubmit={(event) => void addTime(event)}>
            <Input
              value={adding?.minutes ?? ""}
              onChange={(event) => adding && setAdding({ ...adding, minutes: event.target.value })}
              inputMode="numeric"
              aria-label="Минуты"
              placeholder="Минуты"
              required
              className="h-10"
            />
            <Input
              type="date"
              value={adding?.date ?? ""}
              onChange={(event) => adding && setAdding({ ...adding, date: event.target.value })}
              aria-label="Дата"
              max={localDateInput()}
              required
              className="h-10"
            />
            <Button type="submit" className="h-10" disabled={pending}>
              Добавить
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PeriodSummary({
  summary,
  onAdd,
}: {
  summary: { total: number; rows: { id: number; name: string; deleted: boolean; seconds: number; goal: string | null }[] };
  onAdd: (id: number, name: string) => void;
}) {
  const idle = summary.rows.filter((item) => item.seconds === 0 && item.goal && !item.deleted);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
        <span className="font-medium">Всего</span>
        <span className="tabular-nums">{formatTotal(summary.total)}</span>
      </div>
      {idle.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-3 px-1">
          <span className="min-w-0">
            <span className="block font-medium">{item.name}</span>
            {item.deleted ? <span className="text-xs text-muted-foreground">удалена</span> : null}
            <span className="block text-sm text-muted-foreground">{item.goal}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="tabular-nums">{formatTotal(item.seconds)}</span>
            {item.deleted ? null : (
              <button
                type="button"
                className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={`Добавить время ${item.name}`}
                onClick={() => onAdd(item.id, item.name)}
              >
                <Plus className="size-4" />
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
