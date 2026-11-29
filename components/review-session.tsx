"use client";

import Link from "next/link";
import { ArchiveRestore, Eye, Layers, Pause, Play, Shuffle, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { FieldView } from "@/components/field-view";
import { Button } from "@/components/ui/button";
import { gradePreview, reviewCard, suspendCard, undoReview, unsuspendCard } from "@/lib/actions";
import { formatInterval } from "@/lib/format";
import type { GradePreview, ReviewMode, SessionCard } from "@/lib/types";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SHORT_WAIT_MS = 15 * 60 * 1000;

function formatReviewTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const clock = [minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
  return hours > 0 ? `${hours}:${clock}` : clock;
}

function ReviewTimer() {
  const elapsedRef = useRef(0);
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
  }, [running]);

  return (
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
}) {
  const [queue, setQueue] = useState<QueueCard[]>(() => (mode ? buildQueue(initialCards, mode) : []));
  const [deferred, setDeferred] = useState<{ dueAt: number; card: QueueCard }[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [preview, setPreview] = useState<GradePreview | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ logId: number; card: QueueCard } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const saving = useRef(new Set<number>());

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
    if (!current) return;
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
  }, [current]);

  const grade = useCallback(async (rating: 1 | 3) => {
    if (!current || saving.current.has(current.id)) return;
    const card = current;
    saving.current.add(card.id);
    setError(null);
    setRevealed(false);
    setQueue((items) => items.filter((item) => item.key !== card.key));
    try {
      const result = await reviewCard(card.id, rating, card.direction);
      setUndo({ logId: result.logId, card });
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
  }, [current]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!current) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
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
  const toolCount = 1 + (undo ? 1 : 0) + (queue.length > 1 ? 1 : 0);
  const toolClass = cn(
    "flex cursor-pointer items-center justify-center px-2 py-2.5 text-center text-xs leading-tight whitespace-normal hover:bg-muted",
    toolCount === 1 ? "h-11 flex-row gap-1.5" : "flex-col gap-1",
  );

  return (
    <div className="mx-auto flex min-h-full w-full max-w-lg flex-col gap-5 px-4 py-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <Link href={titleHref} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <Layers className="size-4 shrink-0" aria-hidden />
            {deckName}
          </Link>
          <p className="mt-1 text-sm">
            {mode === null ? "Выберите порядок" : current ? `Осталось ${remaining}` : "Сессия"}
            {tagLabel ? ` · ${tagLabel}` : ""}
          </p>
        </div>
        {current ? (
          <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "h-9 shrink-0")}>
            Закончить
          </Link>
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
                <span className="text-xs opacity-80">{preview?.again ?? "…"}</span>
              </Button>
              <Button type="button" variant="success" className="h-16 flex-col gap-0" onClick={() => void grade(3)}>
                <span>Вспомнил</span>
                <span className="text-xs opacity-80">{preview?.good ?? "…"}</span>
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
            {undo ? (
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
          <p className="hidden text-xs text-muted-foreground sm:block">
            Пробел показывает ответ. Затем 1 — не вспомнил, 2 — вспомнил.
          </p>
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
          <Link href={doneHref} className={cn(buttonVariants(), "h-10")}>
            {doneLabel}
          </Link>
        </div>
          )}
          <ReviewTimer />
        </div>
      ) : null}
    </div>
  );
}
