"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AppError } from "@/lib/errors";
import * as repo from "@/lib/repo";

function fail(path: string, error: unknown): never {
  if (error instanceof AppError) {
    const joiner = path.includes("?") ? "&" : "?";
    redirect(`${path}${joiner}error=${encodeURIComponent(error.message)}`);
  }
  throw error;
}

function requiredId(formData: FormData, name: string) {
  const id = Number(formData.get(name));
  if (!Number.isInteger(id) || id <= 0) throw new AppError("Некорректный идентификатор");
  return id;
}

function folderIdFrom(formData: FormData) {
  const raw = String(formData.get("folderId") ?? "");
  if (!raw) return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new AppError("Некорректная папка");
  return id;
}

function fieldValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("field:") && typeof value === "string") {
      values[key.slice("field:".length)] = value;
    }
  }
  return values;
}

function refreshDeck(deckId: number) {
  revalidatePath("/");
  revalidatePath(`/decks/${deckId}`);
  revalidatePath(`/decks/${deckId}/review`);
}

export async function createFolder(formData: FormData) {
  try {
    await repo.createFolder(String(formData.get("name") ?? ""));
  } catch (error) {
    fail("/", error);
  }
  revalidatePath("/");
  redirect("/");
}

export async function renameFolder(formData: FormData) {
  const id = Number(formData.get("id"));
  try {
    await repo.renameFolder(id, String(formData.get("name") ?? ""));
  } catch (error) {
    fail("/", error);
  }
  revalidatePath("/");
  redirect("/");
}

function refreshArchive() {
  revalidatePath("/");
  revalidatePath("/archive");
}

export async function archiveDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  const back = deckReturnPath(formData, deckId);
  try {
    await repo.archiveDeck(deckId);
  } catch (error) {
    fail(back, error);
  }
  refreshArchive();
  revalidatePath(`/decks/${deckId}`);
  redirect(back === `/decks/${deckId}` ? "/" : back);
}

export async function restoreDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.restoreDeck(deckId);
  } catch (error) {
    fail("/archive", error);
  }
  refreshArchive();
  revalidatePath(`/decks/${deckId}`);
  redirect("/archive");
}

export async function archiveFolder(formData: FormData) {
  try {
    await repo.archiveFolder(requiredId(formData, "id"));
  } catch (error) {
    fail("/", error);
  }
  refreshArchive();
  redirect("/");
}

export async function restoreFolder(formData: FormData) {
  try {
    await repo.restoreFolder(requiredId(formData, "id"));
  } catch (error) {
    fail("/archive", error);
  }
  refreshArchive();
  redirect("/archive");
}

export async function deleteFolder(formData: FormData) {
  try {
    await repo.deleteFolder(requiredId(formData, "id"));
  } catch (error) {
    fail("/", error);
  }
  revalidatePath("/");
  redirect("/");
}

export async function createDeck(formData: FormData) {
  let deckId = 0;
  try {
    deckId = await repo.createDeck(String(formData.get("name") ?? ""), folderIdFrom(formData));
  } catch (error) {
    fail("/", error);
  }
  revalidatePath("/");
  redirect(`/decks/${deckId}`);
}

function deckReturnPath(formData: FormData, deckId: number) {
  const value = String(formData.get("returnTo") ?? "");
  if (value === "/" || value === `/decks/${deckId}`) return value;
  return `/decks/${deckId}`;
}

export async function updateDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.updateDeck(deckId, String(formData.get("name") ?? ""), folderIdFrom(formData));
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function renameDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  const back = deckReturnPath(formData, deckId);
  try {
    await repo.renameDeck(deckId, String(formData.get("name") ?? ""));
  } catch (error) {
    fail(back, error);
  }
  refreshDeck(deckId);
  redirect(back);
}

export async function shiftFolder(formData: FormData) {
  const folderId = requiredId(formData, "folderId");
  const direction = String(formData.get("direction") ?? "");
  try {
    if (direction !== "up" && direction !== "down") throw new AppError("Некорректное направление");
    await repo.shiftFolder(folderId, direction === "up" ? -1 : 1);
  } catch (error) {
    fail("/", error);
  }
  revalidatePath("/");
}

export async function shiftDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  const direction = String(formData.get("direction") ?? "");
  try {
    if (direction !== "up" && direction !== "down") throw new AppError("Некорректное направление");
    await repo.shiftDeck(deckId, direction === "up" ? -1 : 1);
  } catch (error) {
    fail("/", error);
  }
  revalidatePath("/");
}

export async function moveDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  const back = deckReturnPath(formData, deckId);
  try {
    await repo.moveDeck(deckId, folderIdFrom(formData));
  } catch (error) {
    fail(back, error);
  }
  refreshDeck(deckId);
  redirect(back);
}

export async function deleteDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.deleteDeck(deckId);
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  revalidatePath("/");
  redirect("/");
}

export async function addField(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.addField(deckId, String(formData.get("name") ?? ""), String(formData.get("kind") ?? ""), String(formData.get("side") ?? ""));
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function updateField(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.updateField(requiredId(formData, "fieldId"), String(formData.get("name") ?? ""), String(formData.get("kind") ?? ""), String(formData.get("side") ?? ""));
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function deleteField(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.deleteField(requiredId(formData, "fieldId"));
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function createCard(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.createCard(deckId, fieldValues(formData), String(formData.get("tags") ?? ""));
  } catch (error) {
    fail(`/decks/${deckId}/cards/new`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function updateCard(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  const cardId = requiredId(formData, "cardId");
  try {
    await repo.updateCard(cardId, fieldValues(formData), String(formData.get("tags") ?? ""));
  } catch (error) {
    fail(`/decks/${deckId}/cards/${cardId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function deleteCard(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.deleteCard(requiredId(formData, "cardId"));
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function importDeck(formData: FormData) {
  let deckId = 0;
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new AppError("Выберите XML-файл");
    if (file.size > 5_000_000) throw new AppError("Файл больше 5 МБ");
    deckId = await repo.importAlgoXml(await file.text(), folderIdFrom(formData));
  } catch (error) {
    fail("/import", error);
  }
  revalidatePath("/");
  redirect(`/decks/${deckId}`);
}

export async function suspendCard(cardId: number) {
  const deckId = await repo.setCardSuspended(cardId, true);
  refreshDeck(deckId);
}

export async function unsuspendCard(cardId: number) {
  const deckId = await repo.setCardSuspended(cardId, false);
  refreshDeck(deckId);
}

export async function suspendCardForm(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.setCardSuspended(requiredId(formData, "cardId"), formData.get("suspended") !== "0");
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function unsuspendDeck(formData: FormData) {
  const deckId = requiredId(formData, "deckId");
  try {
    await repo.unsuspendDeck(deckId);
  } catch (error) {
    fail(`/decks/${deckId}`, error);
  }
  refreshDeck(deckId);
  redirect(`/decks/${deckId}`);
}

export async function gradePreview(cardId: number, direction: "front" | "back") {
  return await repo.gradePreview(cardId, direction);
}

export async function reviewCard(cardId: number, rating: 1 | 3, direction: "front" | "back") {
  return await repo.reviewCard(cardId, rating, direction);
}

export async function undoReview(logId: number) {
  return await repo.undoReview(logId);
}

function refreshActivities() {
  revalidatePath("/tools/activities");
  revalidatePath("/tools/activities/stats");
}

export async function createActivity(name: string) {
  const activity = await repo.createActivity(name);
  refreshActivities();
  return activity;
}

export async function updateActivity(id: number, name: string, goal: { min: number; target: number; max: number } | null) {
  const activity = await repo.updateActivity(id, name, goal);
  refreshActivities();
  return activity;
}

export async function loadActivityWeek(from: string, to: string) {
  return await repo.activityWeek(from, to);
}

export async function deleteActivity(id: number) {
  await repo.deleteActivity(id);
  refreshActivities();
}

export async function shiftActivity(id: number, direction: -1 | 1) {
  await repo.shiftActivity(id, direction);
  refreshActivities();
}

export async function logActivityTime(activityId: number, seconds: number, endedAt?: string) {
  await repo.logActivityTime(activityId, seconds, endedAt);
  refreshActivities();
}

export async function loadActivityReport(from: string, to: string) {
  return await repo.activityReport(from, to);
}

export async function loadActivityGoalHistory() {
  return await repo.activityGoalHistory();
}

export async function updateActivityLog(id: number, seconds: number, endedAt: string) {
  await repo.updateActivityLog(id, seconds, endedAt);
  refreshActivities();
}

export async function deleteActivityLog(id: number) {
  await repo.deleteActivityLog(id);
  refreshActivities();
}

export async function rememberReviewActivity(scope: "deck" | "folder", scopeId: number, activityId: number | null) {
  await repo.rememberReviewActivity(scope, scopeId, activityId);
}

export async function finishReviewStudy(
  scope: "deck" | "folder",
  scopeId: number,
  activityId: number | null,
  seconds: number,
) {
  await repo.finishReviewStudy(scope, scopeId, activityId, seconds);
  refreshActivities();
}
