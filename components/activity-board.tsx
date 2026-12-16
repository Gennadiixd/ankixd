"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { TimerStarts } from "@/components/timer-starts";
import { PageHeader, Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createActivity, deleteActivity, logActivityTime, renameActivity } from "@/lib/actions";

type ActivityItem = { id: number; name: string };

export function ActivityBoard({ initialActivities }: { initialActivities: ActivityItem[] }) {
  const [activities, setActivities] = useState(initialActivities);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [open, setOpen] = useState<ActivityItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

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

  async function saveName(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || pending) return;
    setPending(true);
    setError(null);
    try {
      const saved = await renameActivity(editing.id, editing.name);
      setActivities((items) => items.map((item) => (item.id === saved.id ? saved : item)));
      setEditing(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось переименовать");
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
            <form key={activity.id} className="flex gap-2" onSubmit={(event) => void saveName(event)}>
              <Input
                value={editing.name}
                onChange={(event) => setEditing({ id: activity.id, name: event.target.value })}
                aria-label="Название активности"
                maxLength={80}
                required
                className="h-10"
              />
              <Button type="submit" className="h-10" disabled={pending}>
                Сохранить
              </Button>
              <Button type="button" variant="outline" className="h-10" onClick={() => setEditing(null)}>
                Отмена
              </Button>
            </form>
          ) : (
            <div key={activity.id} className="flex items-center gap-1 rounded-xl bg-card px-2 py-2 ring-1 ring-foreground/10">
              <button
                type="button"
                className="min-w-0 flex-1 cursor-pointer px-2 py-2 text-left font-medium"
                onClick={() => setOpen(activity)}
              >
                {activity.name}
              </button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Изменить ${activity.name}`}
                onClick={() => setEditing({ id: activity.id, name: activity.name })}
              >
                <Pencil />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Удалить ${activity.name}`}
                onClick={() => void remove(activity)}
              >
                <Trash2 />
              </Button>
            </div>
          ),
        )}
      </div>
    </Shell>
  );
}
