"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArchiveRestore, Eye, Layers, Pause, Play, Shuffle, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useBackHref } from "@/components/back-nav";
import { FieldView } from "@/components/field-view";
import { Button } from "@/components/ui/button";
import { finishReviewStudy, gradePreview, rememberReviewActivity, reviewCard, suspendCard, undoReview, unsuspendCard } from "@/lib/actions";
import { formatInterval } from "@/lib/format";
import type { GradePreview, ReviewMode, SessionCard } from "@/lib/types";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SHORT_WAIT_MS = 15 * 60 * 1000;

type ReviewProgress = {
  remembered: number;
  forgotten: number;
  missed: { card: QueueCard; times: number }[];
};

function reviewProgressKey(
  scope: "deck" | "folder",
  id: number,
  mode: ReviewMode,
  suspended: boolean,
  tagsQuery?: string,
) {
  return `ankixd-review:${scope}:${id}:${mode}:${suspended ? 1 : 0}:${tagsQuery ?? ""}`;
}

function readReviewProgress(key: string): ReviewProgress | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReviewProgress;
    if (!Number.isInteger(parsed.remembered) || !Number.isInteger(parsed.forgotten) || !Array.isArray(parsed.missed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeReviewProgress(key: string, progress: ReviewProgress) {
  sessionStorage.setItem(key, JSON.stringify(progress));
}

function formatReviewTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours > 0 && minutes === 0) return `${hours} ч`;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  return `${minutes} мин`;
}

function ReviewTimer({
  elapsedRef,
  activities,
  activityId,
  onActivity,
}: {
  elapsedRef: RefObject<number>;
  activities: { id: number; name: string }[];
  activityId: number | null;
  onActivity: (id: number | null) => void;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [running, setRunning] = useState(true);

  useEffect(() => {
    if (!running) return;
    const origin = Date.now() - elapsedRef.current;
    const id = window.setInterval(() => {
      const next = Date.now() - origin;
      elapsedRef.current = next;
      setElapsedMs(next);
    }, 250);
    return () => window.clearInterval(id);
  }, [elapsedRef, running]);

  return (
    <div className="flex flex-col items-center gap-2">
      <select
        aria-label="Активность"
        className="h-8 max-w-full rounded-lg border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        value={activityId ?? ""}
        onChange={(event) => onActivity(event.target.value ? Number(event.target.value) : null)}
      >
        <option value="">Активность</option>
        {activities.map((activity) => (
          <option key={activity.id} value={activity.id}>
            {activity.name}
          </option>
        ))}
      </select>
      <div className="flex items-center justify-center gap-3 text-sm text-muted-foreground">
        <span className="tabular-nums tracking-wide">{formatReviewTime(elapsedMs)}</span>
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 hover:bg-muted hover:text-foreground"
          onClick={() => setRunning((value) => !value)}
        >
          {running ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
          {running ? "Пауза" : "Продолжить"}
        </button>
      </div>
    </div>
  );
}

const MODES: { id: ReviewMode; label: string }[] = [
  { id: "front", label: "Лицо → оборот" },
  { id: "back", label: "Оборот → лицо" },
  { id: "both", label: "Оба" },
];

type CardDirection = "front" | "back";

type QueueCard = SessionCard & {
  key: string;
  direction: CardDirection;
};

function buildQueue(cards: SessionCard[], mode: ReviewMode): QueueCard[] {
  const directed = (card: SessionCard, direction: CardDirection): QueueCard => ({
    ...card,
    direction,
    key: `${card.id}:${direction}`,
  });
  const fronts = cards
    .filter((card) => card.dueFront)
    .sort((a, b) => a.frontOrder - b.frontOrder)
    .map((card) => directed(card, "front"));
  const backs = cards
    .filter((card) => card.dueBack)
    .sort((a, b) => a.backOrder - b.backOrder)
    .map((card) => directed(card, "back"));
  if (mode === "front") return fronts;
  if (mode === "back") return backs;
  return [...fronts, ...backs];
}

function present(card: QueueCard) {
  const question = card.direction === "front" ? card.front : card.back;
  const answer = card.direction === "front" ? card.back : card.front;
  return {
    prompt: question[0] ?? null,
    answer: answer[0] ?? null,
    extra: [...question.slice(1), ...answer.slice(1), ...card.extra],
    emptyPrompt: card.direction === "front" ? "На лице карточки пусто" : "На обороте пусто",
    emptyAnswer: card.direction === "front" ? "На обороте пусто" : "На лице карточки пусто",
    label: card.direction === "front" ? "Лицо → оборот" : "Оборот → лицо",
  };
}

export function ReviewSession({
  deckId,
  deckName,
  tagLabel,
  initialCards,
  suspended = false,
  mode,
  choosePath,
  tagsQuery,
  titleHref = `/decks/${deckId}`,
  doneHref = `/decks/${deckId}`,
  doneLabel = "К колоде",
  activityScope,
  activities,
  defaultActivityId,
}: {
  deckId: number;
  deckName: string;
  tagLabel?: string;
  initialCards: SessionCard[];
  suspended?: boolean;
  mode: ReviewMode | null;
  choosePath: string;
  tagsQuery?: string;
  titleHref?: string;
  doneHref?: string;
  doneLabel?: string;
  activityScope: "deck" | "folder";
  activities: { id: number; name: string }[];
  defaultActivityId: number | null;
}) {
  const router = useRouter();
  const [queue, setQueue] = useState<QueueCard[]>(() => (mode ? buildQueue(initialCards, mode) : []));
  const [deferred, setDeferred] = useState<{ dueAt: number; card: QueueCard }[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [preview, setPreview] = useState<GradePreview | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ logId: number; card: QueueCard; rating: 1 | 3 } | null>(null);
  const [answered, setAnswered] = useState({ remembered: 0, forgotten: 0 });
  const [missed, setMissed] = useState<{ card: QueueCard; times: number }[]>([]);
  const [paused, setPaused] = useState<{ queue: QueueCard[]; deferred: { dueAt: number; card: QueueCard }[] } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [activityId, setActivityId] = useState<number | null>(defaultActivityId);
  const [finishing, setFinishing] = useState(false);
  const [progressReady, setProgressReady] = useState(false);
  const saving = useRef(new Set<number>());
  const elapsedRef = useRef(0);
  const logged = useRef(false);
  const progressKey = mode ? reviewProgressKey(activityScope, deckId, mode, suspended, tagsQuery) : null;
  const { setHref: setBackHref, setFinish } = useBackHref();
  const reviewFinished = mode !== null && queue.length === 0 && deferred.length === 0;
  const finishStudyRef = useRef<(href: string) => Promise<void>>(async () => {});

  useEffect(() => {
    if (activityScope !== "deck") return;
    setBackHref(reviewFinished ? "/" : null);
    return () => setBackHref(null);
  }, [activityScope, reviewFinished, setBackHref]);

  useEffect(() => {
    if (activityScope !== "deck" || mode === null) {
      setFinish(null);
      return;
    }
    setFinish({
      disabled: finishing,
      run: () => {
        void finishStudyRef.current("/");
      },
    });
    return () => setFinish(null);
  }, [activityScope, finishing, mode, setFinish]);

  useEffect(() => {
    if (!progressKey) {
      setProgressReady(true);
      return;
    }
    const saved = readReviewProgress(progressKey);
    if (saved) {
      setAnswered({ remembered: saved.remembered, forgotten: saved.forgotten });
      setMissed(saved.missed);
    }
    setProgressReady(true);
  }, [progressKey]);

  useEffect(() => {
    if (!progressReady || !progressKey) return;
    writeReviewProgress(progressKey, {
      remembered: answered.remembered,
      forgotten: answered.forgotten,
      missed,
    });
  }, [answered.forgotten, answered.remembered, missed, progressKey, progressReady]);

  const current = queue[0];
  const remaining = queue.length + deferred.length;

  useEffect(() => {
    if (deferred.length === 0) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deferred.length]);

  useEffect(() => {
    const ready = deferred.filter((item) => item.dueAt <= now);
    if (ready.length === 0) return;
    setDeferred((items) => items.filter((item) => item.dueAt > now));
    setQueue((items) => {
      const keys = new Set(items.map((card) => card.key));
      return [...items, ...ready.map((item) => item.card).filter((card) => !keys.has(card.key))];
    });
  }, [deferred, now]);

  useEffect(() => {
    if (!current || paused) return;
    let cancelled = false;
    setPreview(null);
    gradePreview(current.id, current.direction).then(
      (value) => {
        if (!cancelled) setPreview(value);
      },
      () => {
        if (!cancelled) setPreview(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [current, paused]);

  function noteMiss(card: QueueCard, delta: 1 | -1) {
    setMissed((items) => {
      const index = items.findIndex((item) => item.card.key === card.key);
      if (delta === 1) {
        if (index === -1) return [...items, { card, times: 1 }];
        const next = items.slice();
        next[index] = { ...next[index], card, times: next[index].times + 1 };
        return next;
      }
      if (index === -1) return items;
      const times = items[index].times - 1;
      if (times <= 0) return items.filter((_, itemIndex) => itemIndex !== index);
      const next = items.slice();
      next[index] = { ...next[index], times };
      return next;
    });
  }

  function startDrill() {
    if (missed.length === 0) return;
    setError(null);
    setRevealed(false);
    setPaused((saved) => saved ?? { queue, deferred });
    setDeferred([]);
    setQueue(missed.map((item) => item.card));
  }

  const grade = useCallback(async (rating: 1 | 3) => {
    if (!current || saving.current.has(current.id)) return;
    const card = current;
    if (paused) {
      setRevealed(false);
      if (rating === 1) {
        setQueue((items) => [...items.filter((item) => item.key !== card.key), card]);
        return;
      }
      setMissed((items) => items.filter((item) => item.card.key !== card.key));
      if (queue.length <= 1) {
        setQueue(paused.queue);
        setDeferred(paused.deferred);
        setPaused(null);
      } else {
        setQueue((items) => items.filter((item) => item.key !== card.key));
      }
      return;
    }
    saving.current.add(card.id);
    setError(null);
    setRevealed(false);
    setQueue((items) => items.filter((item) => item.key !== card.key));
    try {
      const result = await reviewCard(card.id, rating, card.direction);
      setUndo({ logId: result.logId, card, rating });
      setAnswered((counts) =>
        rating === 3
          ? { ...counts, remembered: counts.remembered + 1 }
          : { ...counts, forgotten: counts.forgotten + 1 },
      );
      if (rating === 1) noteMiss(card, 1);
      const dueAt = result.dueAt;
      const dueSoon = dueAt <= Date.now() + 1000;
      const returnThisSession = dueAt <= Date.now() + SHORT_WAIT_MS;
      if (dueSoon) {
        setQueue((items) => (items.some((item) => item.key === card.key) ? items : [...items, card]));
      } else if (returnThisSession) {
        setDeferred((items) =>
          items.some((item) => item.card.key === card.key) ? items : [...items, { dueAt, card }],
        );
      }
    } catch (caught) {
      setQueue((items) => [card, ...items.filter((item) => item.key !== card.key)]);
      setDeferred((items) => items.filter((item) => item.card.key !== card.key));
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить ответ");
    } finally {
      saving.current.delete(card.id);
    }
  }, [current, paused, queue.length]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!current) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      if (!revealed && (event.key === " " || event.key === "Enter")) {
        event.preventDefault();
        setRevealed(true);
        return;
      }
      if (!revealed) return;
      if (event.key === "1") void grade(1);
      if (event.key === "2") void grade(3);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [grade, revealed]);

  async function undoLast() {
    if (!undo || pending) return;
    setPending(true);
    setError(null);
    try {
      await undoReview(undo.logId);
      const card = undo.card;
      const rating = undo.rating;
      setAnswered((counts) =>
        rating === 3
          ? { ...counts, remembered: Math.max(0, counts.remembered - 1) }
          : { ...counts, forgotten: Math.max(0, counts.forgotten - 1) },
      );
      if (rating === 1) noteMiss(card, -1);
      setQueue((items) => [card, ...items.filter((item) => item.key !== card.key)]);
      setDeferred((items) => items.filter((item) => item.card.key !== card.key));
      setUndo(null);
      setRevealed(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось отменить ответ");
    } finally {
      setPending(false);
    }
  }

  async function parkCurrent() {
    if (!current || saving.current.has(current.id)) return;
    const card = current;
    const queued = queue.filter((item) => item.id === card.id);
    const waiting = deferred.filter((item) => item.card.id === card.id);
    saving.current.add(card.id);
    setError(null);
    setRevealed(false);
    setQueue((items) => items.filter((item) => item.id !== card.id));
    setDeferred((items) => items.filter((item) => item.card.id !== card.id));
    try {
      if (suspended) await unsuspendCard(card.id);
      else await suspendCard(card.id);
      setMissed((items) => items.filter((item) => item.card.id !== card.id));
      if (paused) {
        const saved = {
          queue: paused.queue.filter((item) => item.id !== card.id),
          deferred: paused.deferred.filter((item) => item.card.id !== card.id),
        };
        const drillLeft = queue.filter((item) => item.id !== card.id);
        if (drillLeft.length === 0) {
          setQueue(saved.queue);
          setDeferred(saved.deferred);
          setPaused(null);
        } else {
          setPaused(saved);
        }
      }
    } catch (caught) {
      setQueue((items) => [...queued, ...items.filter((item) => item.id !== card.id)]);
      setDeferred((items) => [...waiting, ...items.filter((item) => item.card.id !== card.id)]);
      setError(caught instanceof Error ? caught.message : suspended ? "Не удалось вернуть карточку" : "Не удалось отложить карточку");
    } finally {
      saving.current.delete(card.id);
    }
  }

  function chooseHref(next: ReviewMode) {
    const params = new URLSearchParams();
    if (suspended) params.set("suspended", "1");
    if (tagsQuery) params.set("tags", tagsQuery);
    params.set("dir", next);
    return `${choosePath}?${params.toString()}`;
  }

  async function finishStudy(href: string) {
    if (finishing) return;
    setFinishing(true);
    setError(null);
    try {
      if (!logged.current) {
        await finishReviewStudy(activityScope, deckId, activityId, Math.round(elapsedRef.current / 1000));
        logged.current = true;
      }
      if (progressKey) sessionStorage.removeItem(progressKey);
      router.push(href);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить время");
      setFinishing(false);
    }
  }
  finishStudyRef.current = finishStudy;

  function shuffleQueue() {
    setRevealed(false);
    setQueue((items) => {
      const copy = [...items];
      for (let index = copy.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(Math.random() * (index + 1));
        const currentItem = copy[index];
        copy[index] = copy[swap];
        copy[swap] = currentItem;
      }
      return copy;
    });
  }

  const nearest = deferred.reduce((min, item) => Math.min(min, item.dueAt), Number.POSITIVE_INFINITY);
  const view = current ? present(current) : null;
  const toolCount = 1 + (undo && !paused ? 1 : 0) + (queue.length > 1 ? 1 : 0);
  const toolClass = cn(
    "flex cursor-pointer items-center justify-center px-2 py-2.5 text-center text-xs leading-tight whitespace-normal hover:bg-muted",
    toolCount === 1 ? "h-11 flex-row gap-1.5" : "flex-col gap-1",
  );

  return (
    <div className="mx-auto flex min-h-full w-full max-w-lg flex-col gap-5 px-4 py-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          {activityScope === "deck" && mode !== null ? (
            <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Layers className="size-4 shrink-0" aria-hidden />
              {deckName}
            </p>
          ) : (
            <Link href={titleHref} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <Layers className="size-4 shrink-0" aria-hidden />
              {deckName}
            </Link>
          )}
          <div className="mt-1 text-sm">
            {mode === null ? (
              "Выберите порядок"
            ) : (
              <span className="flex flex-col items-start gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2.5 sm:gap-y-1">
                <span>
                  {paused ? `Проверка ${remaining}` : current ? `Осталось ${remaining}` : "Сессия"}
                  {tagLabel ? ` · ${tagLabel}` : ""}
                </span>
                <span className="hidden text-muted-foreground sm:inline" aria-hidden>-</span>
                <span className="font-medium text-success">Вспомнил {answered.remembered}</span>
                <span className="hidden text-muted-foreground sm:inline" aria-hidden>-</span>
                {missed.length > 0 ? (
                  <Button type="button" variant="destructive" size="sm" onClick={startDrill}>
                    Не вспомнил {missed.length}
                  </Button>
                ) : (
                  <span className="font-medium text-destructive">Не вспомнил {missed.length}</span>
                )}
              </span>
            )}
          </div>
        </div>
        {current && activityScope !== "deck" ? (
          <button
            type="button"
            className={cn(buttonVariants({ variant: "outline" }), "h-9 shrink-0")}
            disabled={finishing}
            onClick={() => void finishStudy("/")}
          >
            Закончить
          </button>
        ) : null}
      </header>

      {mode === null ? (
        <div className="flex flex-col gap-2">
          {MODES.map((item) => (
            <Link key={item.id} href={chooseHref(item.id)} className={cn(buttonVariants({ variant: "outline" }), "h-12")}>
              {item.label}
            </Link>
          ))}
          <p className="text-sm text-muted-foreground">
            «Оба» берёт стороны, которым пришёл срок. Лицо и оборот запоминаются отдельно и не сдвигают срок друг другу.
          </p>
        </div>
      ) : null}

      {mode !== null && error ? <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}

      {mode !== null ? (
        <div className="flex flex-1 flex-col gap-5">
          {current ? (
          <>
          <div className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            {mode === "both" && view ? <p className="text-xs text-muted-foreground">{view.label}</p> : null}
            {view?.prompt ? (
              <FieldView field={view.prompt} prominent />
            ) : (
              <p className="text-muted-foreground">{view?.emptyPrompt}</p>
            )}
            {current.tags.length > 0 ? (
              <p className="text-xs text-muted-foreground">{current.tags.join(" · ")}</p>
            ) : null}
            {revealed && view ? (
              <div className="flex flex-col gap-4 border-t pt-4">
                {view.answer ? (
                  <FieldView field={view.answer} prominent />
                ) : (
                  <p className="text-muted-foreground">{view.emptyAnswer}</p>
                )}
              </div>
            ) : null}
          </div>
          {revealed && view && view.extra.length > 0 ? (
            <div className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
              {view.extra.map((field, index) => (
                <FieldView key={`${field.name}-${index}`} field={field} />
              ))}
            </div>
          ) : null}

          {revealed ? (
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="destructive"
                className="h-16 flex-col gap-0"
                onClick={() => void grade(1)}
              >
                <span>Не вспомнил</span>
                {paused ? null : <span className="text-xs opacity-80">{preview?.again ?? "…"}</span>}
              </Button>
              <Button type="button" variant="success" className="h-16 flex-col gap-0" onClick={() => void grade(3)}>
                <span>Вспомнил</span>
                {paused ? null : <span className="text-xs opacity-80">{preview?.good ?? "…"}</span>}
              </Button>
            </div>
          ) : (
            <Button type="button" variant="outline" className="h-12" onClick={() => setRevealed(true)}>
              <Eye aria-hidden />
              Показать ответ
            </Button>
          )}
          <div
            className={cn(
              "grid overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10",
              toolCount === 3 ? "grid-cols-3" : toolCount === 2 ? "grid-cols-2" : "grid-cols-1",
            )}
          >
            {undo && !paused ? (
              <button
                type="button"
                className={cn(toolClass, "border-r border-foreground/10")}
                onClick={() => void undoLast()}
              >
                <Undo2 className="size-4" aria-hidden />
                Отменить последний ответ
              </button>
            ) : null}
            {queue.length > 1 ? (
              <button
                type="button"
                className={cn(toolClass, "border-r border-foreground/10")}
                onClick={shuffleQueue}
              >
                <Shuffle className="size-4" aria-hidden />
                Перемешать
              </button>
            ) : null}
            <button
              type="button"
              className={toolClass}
              onClick={() => void parkCurrent()}
            >
              {suspended ? <ArchiveRestore className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
              {suspended ? "Вернуть в колоду" : "Отложить"}
            </button>
          </div>
          {paused ? (
            <p className="text-center text-xs text-muted-foreground">Проверка. Срок этих карточек не меняется.</p>
          ) : (
            <p className="hidden text-xs text-muted-foreground sm:block">
              Пробел показывает ответ. Затем 1 — не вспомнил, 2 — вспомнил.
            </p>
          )}
          </>
          ) : (
        <div className="flex flex-col gap-3">
          <p className="text-base">На сейчас всё.</p>
          {Number.isFinite(nearest) ? (
            <p className="text-sm text-muted-foreground">
              {nearest - now <= SHORT_WAIT_MS
                ? `Следующая карточка из этой сессии через ${formatInterval(new Date(now), nearest)}. Она откроется сама.`
                : `Ближайшая карточка вне этой сессии через ${formatInterval(new Date(now), nearest)}. Её срок виден в колоде.`}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">В этой очереди карточек больше нет.</p>
          )}
          <button
            type="button"
            className={cn(buttonVariants(), "h-10")}
            disabled={finishing}
            onClick={() => void finishStudy(doneHref)}
          >
            {doneLabel}
          </button>
        </div>
          )}
          <ReviewTimer
            elapsedRef={elapsedRef}
            activities={activities}
            activityId={activityId}
            onActivity={(id) => {
              setActivityId(id);
              void rememberReviewActivity(activityScope, deckId, id).catch((caught: unknown) => {
                setError(caught instanceof Error ? caught.message : "Не удалось запомнить активность");
              });
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
