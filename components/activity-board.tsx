"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { TimerStarts } from "@/components/timer-starts";
import { PageHeader, Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createActivity, deleteActivity, loadActivityWeek, logActivityTime, updateActivity } from "@/lib/actions";
import { cn } from "@/lib/utils";

type Goal = { min: number; target: number; max: number };
type ActivityItem = { id: number; name: string; goal: Goal | null };
type Draft = { id: number; name: string; min: string; target: string; max: string };

function weekRange(now = new Date()) {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const day = from.getDay();
  from.setDate(from.getDate() - (day === 0 ? 6 : day - 1));
  const to = new Date(from);
  to.setDate(to.getDate() + 7);
  return { from: from.toISOString(), to: to.toISOString() };
}

function formatSpan(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0 && minutes === 0) return `${hours} ч`;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  if (minutes > 0 && rest === 0) return `${minutes} мин`;
  if (minutes > 0) return `${minutes} мин ${rest} с`;
  return `${rest} с`;
}

function formatLeft(seconds: number) {
  if (seconds < 60) return "меньше минуты";
  return formatSpan(Math.round(seconds / 60) * 60);
}

function goalStages(goal: Goal) {
  const raw = [
    { name: "min", at: goal.min },
    { name: "100%", at: goal.target },
    { name: "max", at: goal.max },
  ];
  const groups: { at: number; names: string[] }[] = [];
  for (const stage of raw) {
    const last = groups[groups.length - 1];
    if (last && last.at === stage.at) last.names.push(stage.name);
    else groups.push({ at: stage.at, names: [stage.name] });
  }
  return groups.map((group, index) => ({
    key: group.names.join("-"),
    at: group.at,
    from: index === 0 ? 0 : groups[index - 1].at / goal.max,
    to: group.at / goal.max,
    text: `${group.names.join(", ")}(${formatSpan(group.at)})`,
  }));
}

function goalStatus(seconds: number, goal: Goal) {
  const current = formatSpan(seconds);
  if (seconds >= goal.max) return `${current} · max`;
  const next = seconds < goal.min ? "min" : seconds < goal.target ? "100%" : "max";
  const left = seconds < goal.min ? goal.min - seconds : seconds < goal.target ? goal.target - seconds : goal.max - seconds;
  return `${current} · ещё ${formatLeft(left)} до цели ${next}`;
}

function goalColor(seconds: number, goal: Goal) {
  if (seconds >= goal.max) return "#16a34a";
  if (seconds >= goal.target) return "#b7ebc6";
  if (seconds >= goal.min) return "#f0c400";
  return "#000000";
}

function hoursField(seconds: number) {
  return String(Math.round((seconds / 3600) * 100) / 100);
}

function draftOf(activity: ActivityItem): Draft {
  return {
    id: activity.id,
    name: activity.name,
    min: activity.goal ? hoursField(activity.goal.min) : "",
    target: activity.goal ? hoursField(activity.goal.target) : "",
    max: activity.goal ? hoursField(activity.goal.max) : "",
  };
}

function parseHours(value: string) {
  const trimmed = value.trim().replace(",", ".");
  if (!trimmed) return null;
  const hours = Number(trimmed);
  if (!Number.isFinite(hours)) return Number.NaN;
  return hours;
}

function readGoal(draft: Draft) {
  const values = [parseHours(draft.min), parseHours(draft.target), parseHours(draft.max)];
  if (values.every((value) => value == null)) return null;
  if (values.some((value) => value == null || Number.isNaN(value))) throw new Error("Укажите минимум, 100% и максимум");
  return { min: values[0] as number, target: values[1] as number, max: values[2] as number };
}

function GoalBar({ seconds, goal }: { seconds: number; goal: Goal }) {
  const width = Math.min(100, (seconds / goal.max) * 100);
  const stages = goalStages(goal);
  const next = stages.find((stage) => seconds < stage.at);
  return (
    <div className="mt-2">
      <div className="relative mb-1 h-3.5">
        {stages.map((stage) => {
          const mid = ((stage.from + stage.to) / 2) * 100;
          const edge = mid <= 18 ? "left" : mid >= 82 ? "right" : "center";
          const reached = seconds >= stage.at;
          return (
            <span
              key={stage.key}
              className={cn(
                "absolute top-0 whitespace-nowrap text-[10px] leading-none",
                reached ? "font-medium text-foreground" : stage.key === next?.key ? "text-foreground" : "text-muted-foreground",
                edge === "center" && "-translate-x-1/2",
              )}
              style={edge === "left" ? { left: 0 } : edge === "right" ? { right: 0 } : { left: `${mid}%` }}
            >
              {stage.text}
            </span>
          );
        })}
      </div>
      <div className="relative h-2 overflow-hidden rounded-full bg-foreground/10" role="img" aria-label={goalStatus(seconds, goal)}>
        <div className="h-full rounded-full" style={{ width: `${width}%`, backgroundColor: goalColor(seconds, goal) }} />
        {stages.map((stage) =>
          stage.to < 0.995 ? (
            <span key={stage.key} className="absolute inset-y-0 w-px bg-foreground/40" style={{ left: `${stage.to * 100}%` }} />
          ) : null,
        )}
      </div>
    </div>
  );
}

export function ActivityBoard({ initialActivities }: { initialActivities: ActivityItem[] }) {
  const [activities, setActivities] = useState(initialActivities);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<Draft | null>(null);
  const [open, setOpen] = useState<ActivityItem | null>(null);
  const [week, setWeek] = useState<Map<number, number> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const range = weekRange();
    loadActivityWeek(range.from, range.to).then(
      (rows) => {
        if (!cancelled) setWeek(new Map(rows.map((row) => [row.id, row.seconds])));
      },
      (caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "Не удалось загрузить неделю");
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const created = await createActivity(name);
      setActivities((items) => [created, ...items]);
      setName("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось создать активность");
    } finally {
      setPending(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || pending) return;
    let goal: Goal | null;
    try {
      goal = readGoal(editing);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Некорректная цель");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const saved = await updateActivity(editing.id, editing.name, goal);
      setActivities((items) => items.map((item) => (item.id === saved.id ? saved : item)));
      setEditing(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить активность");
    } finally {
      setPending(false);
    }
  }

  async function remove(activity: ActivityItem) {
    if (pending) return;
    if (!window.confirm(`Удалить активность «${activity.name}»? Записи времени останутся в статистике.`)) return;
    setPending(true);
    setError(null);
    try {
      await deleteActivity(activity.id);
      setActivities((items) => items.filter((item) => item.id !== activity.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось удалить активность");
    } finally {
      setPending(false);
    }
  }

  if (open) {
    return (
      <TimerStarts
        title={open.name}
        showRunningTitle
        back={{ onBack: () => setOpen(null) }}
        onRecord={async (elapsedMs) => {
          const seconds = Math.round(elapsedMs / 1000);
          if (seconds < 1) return;
          await logActivityTime(open.id, seconds);
          setWeek((current) => {
            const next = new Map(current);
            next.set(open.id, (next.get(open.id) ?? 0) + seconds);
            return next;
          });
        }}
      />
    );
  }

  return (
    <Shell>
      <PageHeader
        title="Активности"
        action={
          <Link href="/tools/activities/stats" className="pt-1 text-sm text-muted-foreground">
            Статистика
          </Link>
        }
      />
      <form className="flex gap-2" onSubmit={(event) => void add(event)}>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Новая активность"
          aria-label="Новая активность"
          maxLength={80}
          required
          className="h-10"
        />
        <Button type="submit" className="h-10" disabled={pending}>
          Добавить
        </Button>
      </form>
      {error ? <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      {activities.length === 0 ? <p className="text-sm text-muted-foreground">Пока нет активностей.</p> : null}
      <div className="flex flex-col gap-2">
        {activities.map((activity) =>
          editing?.id === activity.id ? (
            <form key={activity.id} className="flex flex-col gap-2 rounded-xl bg-card p-3 ring-1 ring-foreground/10" onSubmit={(event) => void save(event)}>
              <Input
                value={editing.name}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                aria-label="Название активности"
                maxLength={80}
                required
                className="h-10"
              />
              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Минимум
                  <Input
                    value={editing.min}
                    onChange={(event) => setEditing({ ...editing, min: event.target.value })}
                    inputMode="decimal"
                    aria-label="Минимум, часы"
                    placeholder="ч"
                    className="h-10"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  100%
                  <Input
                    value={editing.target}
                    onChange={(event) => setEditing({ ...editing, target: event.target.value })}
                    inputMode="decimal"
                    aria-label="100%, часы"
                    placeholder="ч"
                    className="h-10"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                  Максимум
                  <Input
                    value={editing.max}
                    onChange={(event) => setEditing({ ...editing, max: event.target.value })}
                    inputMode="decimal"
                    aria-label="Максимум, часы"
                    placeholder="ч"
                    className="h-10"
                  />
                </label>
              </div>
              <p className="text-xs text-muted-foreground">Часы за неделю</p>
              <div className="flex gap-2">
                <Button type="submit" className="h-10" disabled={pending}>
                  Сохранить
                </Button>
                <Button type="button" variant="outline" className="h-10" onClick={() => setEditing(null)}>
                  Отмена
                </Button>
                {editing.min || editing.target || editing.max ? (
                  <button
                    type="button"
                    className="cursor-pointer px-1 text-sm text-muted-foreground"
                    onClick={() => setEditing({ ...editing, min: "", target: "", max: "" })}
                  >
                    Убрать цель
                  </button>
                ) : null}
              </div>
            </form>
          ) : (
            <div key={activity.id} className="flex items-center gap-1 rounded-xl bg-card px-2 py-2 ring-1 ring-foreground/10">
              <button type="button" className="min-w-0 flex-1 cursor-pointer px-2 py-2 text-left" onClick={() => setOpen(activity)}>
                <span className="block font-medium">{activity.name}</span>
                {activity.goal && week ? (
                  <>
                    <GoalBar seconds={week.get(activity.id) ?? 0} goal={activity.goal} />
                    <span className="mt-1.5 block text-xs text-muted-foreground tabular-nums">{goalStatus(week.get(activity.id) ?? 0, activity.goal)}</span>
                  </>
                ) : null}
              </button>
              <Button type="button" variant="ghost" size="icon" aria-label={`Изменить ${activity.name}`} onClick={() => setEditing(draftOf(activity))}>
                <Pencil />
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label={`Удалить ${activity.name}`} onClick={() => void remove(activity)}>
                <Trash2 />
              </Button>
            </div>
          ),
        )}
      </div>
    </Shell>
  );
}
