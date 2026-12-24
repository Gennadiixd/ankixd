import type BetterSqlite3 from "better-sqlite3";
import { requireUserId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { cardPreview } from "@/lib/format";
import { forgetImages, imageIdsIn, sweepAbandonedImages } from "@/lib/images";
import { renderRichText } from "@/lib/html";
import { previewGrades, readyScheduler, reviveCard, scheduleCard, toStored } from "@/lib/scheduler";
import { parseTagList } from "@/lib/tags";
import type { CardDirection, FieldKind, FieldSide, ReviewMode, SessionCard, ShownField } from "@/lib/types";
import { buildAlgoXml, parseAlgoXml } from "@/lib/xml";

type DeckRow = {
  id: number;
  folder_id: number | null;
  name: string;
  archived_at: string | null;
  folder_archived_at: string | null;
};

type FieldRow = {
  id: number;
  deck_id: number;
  name: string;
  kind: FieldKind;
  side: FieldSide;
  position: number;
};

type CardRow = {
  id: number;
  deck_id: number;
  due_at: string;
  state: number;
  fsrs_json: string;
  back_due_at: string;
  back_state: number;
  back_fsrs_json: string;
};

export type FolderItem = { id: number; name: string };

export type DeckSummary = {
  id: number;
  folderId: number | null;
  name: string;
  newCount: number;
  dueCount: number;
  suspendedCount: number;
  cardCount: number;
};

export type FieldItem = {
  id: number;
  name: string;
  kind: FieldKind;
  side: FieldSide;
};

export type TagItem = { name: string; cardCount: number };

export type CardSummary = {
  id: number;
  state: number;
  dueAt: string;
  suspended: boolean;
  preview: string;
  tags: string[];
};

const NAME_LIMIT = 200;

function nextDeckPosition(db: BetterSqlite3.Database, userId: number, folderId: number | null) {
  const row = db
    .prepare(`SELECT COALESCE(MAX(position), -1) AS pos FROM decks WHERE user_id = ? AND folder_id IS ?`)
    .get(userId, folderId) as { pos: number };
  return Number(row.pos) + 1;
}

function nextFolderPosition(db: BetterSqlite3.Database, userId: number) {
  const row = db
    .prepare(`SELECT COALESCE(MAX(position), -1) AS pos FROM folders WHERE user_id = ? AND archived_at IS NULL`)
    .get(userId) as { pos: number };
  return Number(row.pos) + 1;
}

function cleanName(value: string, label: string) {
  const name = value.trim();
  if (!name) throw new AppError(`Введите название: ${label}`);
  if (name.length > NAME_LIMIT) throw new AppError("Название слишком длинное");
  return name;
}

async function findDeck(id: number) {
  const userId = await requireUserId();
  return (
    (getDb()
      .prepare(
        `SELECT d.id, d.folder_id, d.name, d.archived_at, f.archived_at AS folder_archived_at
         FROM decks d
         LEFT JOIN folders f ON f.id = d.folder_id
         WHERE d.id = ? AND d.user_id = ?`,
      )
      .get(id, userId) as DeckRow | undefined) ?? null
  );
}

async function requireDeck(id: number) {
  const deck = await findDeck(id);
  if (!deck) throw new AppError("Колода не найдена");
  return deck;
}

async function requireFolder(id: number) {
  const userId = await requireUserId();
  const folder = getDb()
    .prepare(`SELECT id, name FROM folders WHERE id = ? AND user_id = ?`)
    .get(id, userId) as FolderItem | undefined;
  if (!folder) throw new AppError("Папка не найдена");
  return folder;
}

async function assertFolder(folderId: number | null) {
  if (folderId == null) return;
  const folder = await requireFolder(folderId);
  const archived = getDb()
    .prepare(`SELECT archived_at FROM folders WHERE id = ?`)
    .get(folder.id) as { archived_at: string | null };
  if (archived.archived_at) throw new AppError("Папка в архиве");
}

function listFieldRows(deckId: number) {
  return getDb()
    .prepare(`SELECT id, deck_id, name, kind, side, position FROM fields WHERE deck_id = ? ORDER BY position, id`)
    .all(deckId) as FieldRow[];
}

function toFieldItem(field: FieldRow): FieldItem {
  return { id: field.id, name: field.name, kind: field.kind, side: field.side };
}

export async function listHome() {
  const userId = await requireUserId();
  const now = new Date().toISOString();
  const folders = getDb()
    .prepare(`SELECT id, name FROM folders WHERE user_id = ? AND archived_at IS NULL ORDER BY position, id`)
    .all(userId) as FolderItem[];
  const rows = getDb()
    .prepare(
      `SELECT d.id, d.folder_id AS folderId, d.name,
              COALESCE(SUM(CASE WHEN c.suspended = 0 AND c.state = 0 THEN 1 ELSE 0 END), 0) AS newCount,
              COALESCE(SUM(CASE WHEN c.suspended = 0 AND c.id IS NOT NULL AND c.state != 0 AND c.due_at <= ? THEN 1 ELSE 0 END), 0) AS dueCount,
              COALESCE(SUM(CASE WHEN c.suspended = 1 THEN 1 ELSE 0 END), 0) AS suspendedCount,
              COUNT(c.id) AS cardCount
       FROM decks d
       LEFT JOIN cards c ON c.deck_id = d.id
       LEFT JOIN folders f ON f.id = d.folder_id
       WHERE d.user_id = ? AND d.archived_at IS NULL AND (d.folder_id IS NULL OR f.archived_at IS NULL)
       GROUP BY d.id
       ORDER BY d.position, d.id`,
    )
    .all(now, userId) as DeckSummary[];
  return { folders, decks: rows };
}

export async function listArchive() {
  const userId = await requireUserId();
  const now = new Date().toISOString();
  const folders = getDb()
    .prepare(`SELECT id, name FROM folders WHERE user_id = ? AND archived_at IS NOT NULL ORDER BY archived_at DESC, id`)
    .all(userId) as FolderItem[];
  const rows = getDb()
    .prepare(
      `SELECT d.id, d.folder_id AS folderId, d.name, f.name AS folderName, f.archived_at AS folderArchivedAt,
              COALESCE(SUM(CASE WHEN c.suspended = 0 AND c.state = 0 THEN 1 ELSE 0 END), 0) AS newCount,
              COALESCE(SUM(CASE WHEN c.suspended = 0 AND c.id IS NOT NULL AND c.state != 0 AND c.due_at <= ? THEN 1 ELSE 0 END), 0) AS dueCount,
              COALESCE(SUM(CASE WHEN c.suspended = 1 THEN 1 ELSE 0 END), 0) AS suspendedCount,
              COUNT(c.id) AS cardCount
       FROM decks d
       LEFT JOIN cards c ON c.deck_id = d.id
       LEFT JOIN folders f ON f.id = d.folder_id
       WHERE d.user_id = ? AND (d.archived_at IS NOT NULL OR f.archived_at IS NOT NULL)
       GROUP BY d.id
       ORDER BY d.position, d.id`,
    )
    .all(now, userId) as (DeckSummary & { folderName: string | null; folderArchivedAt: string | null })[];
  return { folders, decks: rows };
}

export async function listUserFields() {
  const userId = await requireUserId();
  return getDb()
    .prepare(
      `SELECT f.id, f.deck_id AS deckId, f.name, f.kind, f.side
       FROM fields f
       JOIN decks d ON d.id = f.deck_id
       WHERE d.user_id = ?
       ORDER BY f.position, f.id`,
    )
    .all(userId) as (FieldItem & { deckId: number })[];
}

export async function listFolders() {
  const userId = await requireUserId();
  return getDb()
    .prepare(`SELECT id, name FROM folders WHERE user_id = ? AND archived_at IS NULL ORDER BY position, id`)
    .all(userId) as FolderItem[];
}

export async function createFolder(name: string) {
  const userId = await requireUserId();
  const clean = cleanName(name, "папка");
  const db = getDb();
  db.prepare(`INSERT INTO folders (user_id, name, position, created_at) VALUES (?, ?, ?, ?)`).run(
    userId,
    clean,
    nextFolderPosition(db, userId),
    new Date().toISOString(),
  );
}

export async function shiftFolder(id: number, direction: -1 | 1) {
  const userId = await requireUserId();
  await requireFolder(id);
  const db = getDb();
  const folders = db
    .prepare(`SELECT id FROM folders WHERE user_id = ? AND archived_at IS NULL ORDER BY position, id`)
    .all(userId) as { id: number }[];
  const index = folders.findIndex((item) => item.id === id);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= folders.length) return;
  const ids = folders.map((item) => item.id);
  const swapped = ids[index];
  ids[index] = ids[next];
  ids[next] = swapped;
  const update = db.prepare(`UPDATE folders SET position = ? WHERE id = ? AND user_id = ?`);
  db.transaction(() => {
    ids.forEach((folderId, position) => update.run(position, folderId, userId));
  })();
}

export async function renameFolder(id: number, name: string) {
  const userId = await requireUserId();
  await requireFolder(id);
  getDb().prepare(`UPDATE folders SET name = ? WHERE id = ? AND user_id = ?`).run(cleanName(name, "папка"), id, userId);
}

export async function deleteFolder(id: number) {
  const userId = await requireUserId();
  await requireFolder(id);
  const db = getDb();
  db.transaction(() => {
    const moved = db
      .prepare(`SELECT id FROM decks WHERE folder_id = ? AND user_id = ? ORDER BY position, id`)
      .all(id, userId) as { id: number }[];
    const end = nextDeckPosition(db, userId, null);
    const place = db.prepare(`UPDATE decks SET folder_id = NULL, position = ? WHERE id = ? AND user_id = ?`);
    moved.forEach((deck, index) => place.run(end + index, deck.id, userId));
    db.prepare(`DELETE FROM folders WHERE id = ? AND user_id = ?`).run(id, userId);
  })();
}

export async function archiveDeck(id: number) {
  const userId = await requireUserId();
  await requireDeck(id);
  getDb()
    .prepare(`UPDATE decks SET archived_at = ? WHERE id = ? AND user_id = ? AND archived_at IS NULL`)
    .run(new Date().toISOString(), id, userId);
}

export async function restoreDeck(id: number) {
  const userId = await requireUserId();
  const deck = await requireDeck(id);
  const db = getDb();
  const folderArchived = deck.folder_id != null && deck.folder_archived_at != null;
  const folderId = folderArchived ? null : deck.folder_id;
  db.prepare(`UPDATE decks SET archived_at = NULL, folder_id = ?, position = ? WHERE id = ? AND user_id = ?`).run(
    folderId,
    nextDeckPosition(db, userId, folderId),
    id,
    userId,
  );
}

export async function archiveFolder(id: number) {
  const userId = await requireUserId();
  await requireFolder(id);
  getDb()
    .prepare(`UPDATE folders SET archived_at = ? WHERE id = ? AND user_id = ? AND archived_at IS NULL`)
    .run(new Date().toISOString(), id, userId);
}

export async function restoreFolder(id: number) {
  const userId = await requireUserId();
  await requireFolder(id);
  const db = getDb();
  db.prepare(`UPDATE folders SET archived_at = NULL, position = ? WHERE id = ? AND user_id = ?`).run(
    nextFolderPosition(db, userId),
    id,
    userId,
  );
}

export async function createDeck(name: string, folderId: number | null) {
  const userId = await requireUserId();
  const clean = cleanName(name, "колода");
  await assertFolder(folderId);
  const db = getDb();
  return db.transaction(() => {
    const result = db
      .prepare(`INSERT INTO decks (user_id, folder_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(userId, folderId, clean, nextDeckPosition(db, userId, folderId), new Date().toISOString());
    const deckId = Number(result.lastInsertRowid);
    db.prepare(`INSERT INTO fields (deck_id, name, kind, side, position) VALUES (?, 'Вопрос', 'text', 'front', 0)`).run(deckId);
    db.prepare(`INSERT INTO fields (deck_id, name, kind, side, position) VALUES (?, 'Ответ', 'text', 'back', 1)`).run(deckId);
    return deckId;
  })();
}

export async function updateDeck(id: number, name: string, folderId: number | null) {
  const userId = await requireUserId();
  const deck = await requireDeck(id);
  await assertFolder(folderId);
  const clean = cleanName(name, "колода");
  const db = getDb();
  if (deck.folder_id === folderId) {
    db.prepare(`UPDATE decks SET name = ? WHERE id = ? AND user_id = ?`).run(clean, id, userId);
    return;
  }
  db.prepare(`UPDATE decks SET name = ?, folder_id = ?, position = ? WHERE id = ? AND user_id = ?`).run(
    clean,
    folderId,
    nextDeckPosition(db, userId, folderId),
    id,
    userId,
  );
}

export async function renameDeck(id: number, name: string) {
  const userId = await requireUserId();
  await requireDeck(id);
  getDb()
    .prepare(`UPDATE decks SET name = ? WHERE id = ? AND user_id = ?`)
    .run(cleanName(name, "колода"), id, userId);
}

export async function moveDeck(id: number, folderId: number | null) {
  const userId = await requireUserId();
  const deck = await requireDeck(id);
  await assertFolder(folderId);
  if (deck.folder_id === folderId) return;
  const db = getDb();
  db.prepare(`UPDATE decks SET folder_id = ?, position = ? WHERE id = ? AND user_id = ?`).run(
    folderId,
    nextDeckPosition(db, userId, folderId),
    id,
    userId,
  );
}

export async function shiftDeck(id: number, direction: -1 | 1) {
  const userId = await requireUserId();
  const deck = await requireDeck(id);
  if (deck.folder_id == null) throw new AppError("Колода не в папке");
  const db = getDb();
  const siblings = db
    .prepare(`SELECT id FROM decks WHERE user_id = ? AND folder_id = ? AND archived_at IS NULL ORDER BY position, id`)
    .all(userId, deck.folder_id) as { id: number }[];
  const index = siblings.findIndex((item) => item.id === id);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= siblings.length) return;
  const ids = siblings.map((item) => item.id);
  const swapped = ids[index];
  ids[index] = ids[next];
  ids[next] = swapped;
  const update = db.prepare(`UPDATE decks SET position = ? WHERE id = ? AND user_id = ?`);
  db.transaction(() => {
    ids.forEach((deckId, position) => update.run(position, deckId, userId));
  })();
}

export async function deleteDeck(id: number) {
  const userId = await requireUserId();
  await requireDeck(id);
  const values = valueTexts(
    `SELECT cv.value AS value FROM card_values cv JOIN cards c ON c.id = cv.card_id WHERE c.deck_id = ?`,
    id,
  );
  getDb().prepare(`DELETE FROM decks WHERE id = ? AND user_id = ?`).run(id, userId);
  releaseImages(values);
}

function parseKind(value: string): FieldKind {
  if (value === "text" || value === "rich-text") return value;
  throw new AppError("Неизвестный тип поля");
}

function parseSide(value: string): FieldSide {
  if (value === "front" || value === "back" || value === "both") return value;
  throw new AppError("Неизвестная сторона поля");
}

export async function addField(deckId: number, name: string, kind: string, side: string) {
  await requireDeck(deckId);
  const clean = cleanName(name, "поле");
  const fields = listFieldRows(deckId);
  if (fields.some((field) => field.name === clean)) throw new AppError("Такое поле уже есть");
  const position = fields.reduce((max, field) => Math.max(max, field.position), -1) + 1;
  getDb()
    .prepare(`INSERT INTO fields (deck_id, name, kind, side, position) VALUES (?, ?, ?, ?, ?)`)
    .run(deckId, clean, parseKind(kind), parseSide(side), position);
}

export async function updateField(fieldId: number, name: string, kind: string, side: string) {
  const field = getDb().prepare(`SELECT * FROM fields WHERE id = ?`).get(fieldId) as FieldRow | undefined;
  if (!field || !(await findDeck(field.deck_id))) throw new AppError("Поле не найдено");
  const clean = cleanName(name, "поле");
  if (listFieldRows(field.deck_id).some((item) => item.name === clean && item.id !== fieldId)) {
    throw new AppError("Такое поле уже есть");
  }
  getDb()
    .prepare(`UPDATE fields SET name = ?, kind = ?, side = ? WHERE id = ?`)
    .run(clean, parseKind(kind), parseSide(side), fieldId);
  return field.deck_id;
}

export async function deleteField(fieldId: number) {
  const field = getDb().prepare(`SELECT * FROM fields WHERE id = ?`).get(fieldId) as FieldRow | undefined;
  if (!field || !(await findDeck(field.deck_id))) throw new AppError("Поле не найдено");
  if (listFieldRows(field.deck_id).length <= 1) {
    throw new AppError("В колоде должно остаться хотя бы одно поле");
  }
  const values = valueTexts(`SELECT value FROM card_values WHERE field_id = ?`, fieldId);
  getDb().prepare(`DELETE FROM fields WHERE id = ?`).run(fieldId);
  releaseImages(values);
  return field.deck_id;
}

function replaceTags(db: BetterSqlite3.Database, deckId: number, cardId: number, tags: string[]) {
  db.prepare(`DELETE FROM card_tags WHERE card_id = ?`).run(cardId);
  const findTag = db.prepare(`SELECT id FROM tags WHERE deck_id = ? AND name = ?`);
  const insertTag = db.prepare(`INSERT INTO tags (deck_id, name) VALUES (?, ?)`);
  const link = db.prepare(`INSERT OR IGNORE INTO card_tags (card_id, tag_id) VALUES (?, ?)`);
  for (const tag of tags) {
    let row = findTag.get(deckId, tag) as { id: number } | undefined;
    if (!row) {
      const created = insertTag.run(deckId, tag);
      row = { id: Number(created.lastInsertRowid) };
    }
    link.run(cardId, row.id);
  }
  db.prepare(
    `DELETE FROM tags WHERE deck_id = ? AND NOT EXISTS (SELECT 1 FROM card_tags WHERE tag_id = tags.id)`,
  ).run(deckId);
}

function saveValues(db: BetterSqlite3.Database, cardId: number, fields: FieldRow[], byFieldId: Record<string, string>) {
  const upsert = db.prepare(
    `INSERT INTO card_values (card_id, field_id, value) VALUES (?, ?, ?)
     ON CONFLICT (card_id, field_id) DO UPDATE SET value = excluded.value`,
  );
  let filled = false;
  for (const field of fields) {
    const raw = byFieldId[String(field.id)] ?? "";
    const value = field.kind === "rich-text" ? renderRichText(raw) : raw;
    if (value.trim()) filled = true;
    upsert.run(cardId, field.id, value);
  }
  if (!filled) throw new AppError("Заполните хотя бы одно поле");
}

async function requireCard(cardId: number) {
  const userId = await requireUserId();
  const card = getDb()
    .prepare(
      `SELECT c.id, c.deck_id, c.due_at, c.state, c.fsrs_json, c.back_due_at, c.back_state, c.back_fsrs_json
       FROM cards c
       JOIN decks d ON d.id = c.deck_id
       WHERE c.id = ? AND d.user_id = ?`,
    )
    .get(cardId, userId) as CardRow | undefined;
  if (!card) throw new AppError("Карточка не найдена");
  return card;
}

export async function createCard(deckId: number, byFieldId: Record<string, string>, tagsInput: string) {
  const deck = await requireDeck(deckId);
  const fields = listFieldRows(deck.id);
  if (fields.length === 0) throw new AppError("Сначала добавьте поле");
  const fsrs = await readyScheduler();
  const now = new Date();
  const front = toStored(fsrs.newCard({ now }) as Parameters<typeof toStored>[0]);
  const back = toStored(fsrs.newCard({ now }) as Parameters<typeof toStored>[0]);
  const db = getDb();
  const cardId = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO cards (deck_id, due_at, state, fsrs_json, back_due_at, back_state, back_fsrs_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        deck.id,
        front.dueAt,
        front.state,
        JSON.stringify(front),
        back.dueAt,
        back.state,
        JSON.stringify(back),
        now.toISOString(),
      );
    const createdId = Number(result.lastInsertRowid);
    saveValues(db, createdId, fields, byFieldId);
    replaceTags(db, deck.id, createdId, parseTagList(tagsInput));
    return createdId;
  })();
  sweepAbandonedImages();
  return cardId;
}

function valueTexts(sql: string, id: number) {
  return (getDb().prepare(sql).all(id) as { value: string }[]).map((row) => row.value);
}

function releaseImages(values: string[]) {
  forgetImages(imageIdsIn(values));
  sweepAbandonedImages();
}

export async function updateCard(cardId: number, byFieldId: Record<string, string>, tagsInput: string) {
  const card = await requireCard(cardId);
  const fields = listFieldRows(card.deck_id);
  const previous = valueTexts(`SELECT value FROM card_values WHERE card_id = ?`, card.id);
  const db = getDb();
  db.transaction(() => {
    saveValues(db, card.id, fields, byFieldId);
    replaceTags(db, card.deck_id, card.id, parseTagList(tagsInput));
  })();
  releaseImages(previous);
  return card.deck_id;
}

export async function deleteCard(cardId: number) {
  const card = await requireCard(cardId);
  const previous = valueTexts(`SELECT value FROM card_values WHERE card_id = ?`, card.id);
  const db = getDb();
  db.transaction(() => {
    db.prepare(`DELETE FROM cards WHERE id = ?`).run(card.id);
    db.prepare(
      `DELETE FROM tags WHERE deck_id = ? AND NOT EXISTS (SELECT 1 FROM card_tags WHERE tag_id = tags.id)`,
    ).run(card.deck_id);
  })();
  releaseImages(previous);
  return card.deck_id;
}

export async function exportAlgoXml(deckId: number) {
  const deck = await findDeck(deckId);
  if (!deck) return null;
  const fields = listFieldRows(deckId);
  const cards = getDb()
    .prepare(`SELECT id FROM cards WHERE deck_id = ? ORDER BY id`)
    .all(deckId) as { id: number }[];
  const cardIds = cards.map((card) => card.id);
  const values = loadValues(cardIds);
  const tags = loadTags(cardIds);
  return {
    name: deck.name,
    xml: buildAlgoXml({
      name: deck.name,
      fields: fields.map((field) => ({ name: field.name, kind: field.kind, side: field.side })),
      cards: cards.map((card) => ({
        tags: tags.get(card.id) ?? [],
        values: Object.fromEntries(fields.map((field) => [field.name, values.get(card.id)?.get(field.id) ?? ""])),
      })),
    }),
  };
}

export async function importAlgoXml(xml: string, folderId: number | null) {
  const userId = await requireUserId();
  const parsed = parseAlgoXml(xml);
  await assertFolder(folderId);
  const now = new Date();
  const fsrs = await readyScheduler();
  const db = getDb();
  return db.transaction(() => {
    const deckResult = db
      .prepare(`INSERT INTO decks (user_id, folder_id, name, position, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(userId, folderId, parsed.name, nextDeckPosition(db, userId, folderId), now.toISOString());
    const deckId = Number(deckResult.lastInsertRowid);
    const fieldIds = new Map<string, number>();
    parsed.fields.forEach((field, position) => {
      const result = db
        .prepare(`INSERT INTO fields (deck_id, name, kind, side, position) VALUES (?, ?, ?, ?, ?)`)
        .run(deckId, field.name, field.kind, field.side, position);
      fieldIds.set(field.name, Number(result.lastInsertRowid));
    });
    const insertCard = db.prepare(
      `INSERT INTO cards (deck_id, due_at, state, fsrs_json, back_due_at, back_state, back_fsrs_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertValue = db.prepare(`INSERT INTO card_values (card_id, field_id, value) VALUES (?, ?, ?)`);
    for (const card of parsed.cards) {
      const front = toStored(fsrs.newCard({ now }) as Parameters<typeof toStored>[0]);
      const back = toStored(fsrs.newCard({ now }) as Parameters<typeof toStored>[0]);
      const cardResult = insertCard.run(
        deckId,
        front.dueAt,
        front.state,
        JSON.stringify(front),
        back.dueAt,
        back.state,
        JSON.stringify(back),
        now.toISOString(),
      );
      const cardId = Number(cardResult.lastInsertRowid);
      for (const [name, fieldId] of fieldIds) {
        const raw = card.values[name] ?? "";
        const field = parsed.fields.find((item) => item.name === name);
        insertValue.run(cardId, fieldId, field?.kind === "rich-text" ? renderRichText(raw) : raw);
      }
      replaceTags(db, deckId, cardId, card.tags);
    }
    return deckId;
  })();
}

function loadTags(cardIds: number[]) {
  const grouped = new Map<number, string[]>();
  if (cardIds.length === 0) return grouped;
  const placeholders = cardIds.map(() => "?").join(",");
  const rows = getDb()
    .prepare(
      `SELECT ct.card_id AS cardId, t.name
       FROM card_tags ct
       JOIN tags t ON t.id = ct.tag_id
       WHERE ct.card_id IN (${placeholders})
       ORDER BY t.name COLLATE NOCASE`,
    )
    .all(...cardIds) as { cardId: number; name: string }[];
  for (const row of rows) {
    const list = grouped.get(row.cardId) ?? [];
    list.push(row.name);
    grouped.set(row.cardId, list);
  }
  return grouped;
}

function loadValues(cardIds: number[]) {
  const grouped = new Map<number, Map<number, string>>();
  if (cardIds.length === 0) return grouped;
  const placeholders = cardIds.map(() => "?").join(",");
  const rows = getDb()
    .prepare(`SELECT card_id AS cardId, field_id AS fieldId, value FROM card_values WHERE card_id IN (${placeholders})`)
    .all(...cardIds) as { cardId: number; fieldId: number; value: string }[];
  for (const row of rows) {
    const map = grouped.get(row.cardId) ?? new Map<number, string>();
    map.set(row.fieldId, row.value);
    grouped.set(row.cardId, map);
  }
  return grouped;
}

function projectFields(fields: FieldRow[], values: Map<number, string>, side: FieldSide): ShownField[] {
  return fields
    .filter((field) => field.side === side)
    .map((field) => {
      const value = values.get(field.id) ?? "";
      return {
        name: field.name,
        kind: field.kind,
        value,
        safeHtml: field.kind === "rich-text" ? renderRichText(value) : null,
      };
    })
    .filter((field) => field.value.trim().length > 0);
}

function toSessionCard(
  id: number,
  fields: FieldRow[],
  values: Map<number, string>,
  tags: string[],
  schedule: { dueFront: boolean; dueBack: boolean; frontOrder: number; backOrder: number },
): SessionCard {
  return {
    id,
    front: projectFields(fields, values, "front"),
    back: projectFields(fields, values, "back"),
    extra: projectFields(fields, values, "both"),
    tags,
    ...schedule,
  };
}

let backSchedulesReady = false;

async function ensureBackSchedules() {
  if (backSchedulesReady) return;
  const db = getDb();
  const missing = db.prepare(`SELECT id FROM cards WHERE back_fsrs_json IS NULL`).all() as { id: number }[];
  if (missing.length === 0) {
    backSchedulesReady = true;
    return;
  }
  const fsrs = await readyScheduler();
  const now = new Date();
  const update = db.prepare(
    `UPDATE cards SET back_due_at = ?, back_state = ?, back_fsrs_json = ? WHERE id = ? AND back_fsrs_json IS NULL`,
  );
  db.transaction(() => {
    for (const row of missing) {
      const stored = toStored(fsrs.newCard({ now }) as Parameters<typeof toStored>[0]);
      update.run(stored.dueAt, stored.state, JSON.stringify(stored), row.id);
    }
  })();
  backSchedulesReady = true;
}

function listDue(
  direction: CardDirection,
  scope: { deckId: number } | { folderId: number; userId: number },
  tags: string[],
  suspended: boolean,
  now: string,
) {
  const dueColumn = direction === "back" ? "c.back_due_at" : "c.due_at";
  const stateColumn = direction === "back" ? "c.back_state" : "c.state";
  const order = `ORDER BY CASE ${stateColumn} WHEN 1 THEN 0 WHEN 3 THEN 0 WHEN 2 THEN 1 ELSE 2 END, ${dueColumn}, c.id`;
  const deckScope = "deckId" in scope;
  const from = deckScope ? `FROM cards c` : `FROM cards c JOIN decks d ON d.id = c.deck_id`;
  const scopeSql = deckScope ? `c.deck_id = ?` : `d.folder_id = ? AND d.user_id = ? AND d.archived_at IS NULL`;
  const statusSql = suspended ? `c.suspended = 1` : `c.suspended = 0 AND ${dueColumn} <= ?`;
  const tagSql =
    !suspended && tags.length > 0
      ? `AND EXISTS (
           SELECT 1 FROM card_tags ct
           JOIN tags t ON t.id = ct.tag_id
           WHERE ct.card_id = c.id AND t.name IN (${tags.map(() => "?").join(",")})
         )`
      : "";
  const scopeArgs = deckScope ? [scope.deckId] : [scope.folderId, scope.userId];
  const statusArgs = suspended ? [] : [now];
  const tagArgs = !suspended && tags.length > 0 ? tags : [];
  return getDb()
    .prepare(`SELECT c.id, c.deck_id AS deckId ${from} WHERE ${scopeSql} AND ${statusSql} ${tagSql} ${order}`)
    .all(...scopeArgs, ...statusArgs, ...tagArgs) as { id: number; deckId: number }[];
}

async function loadSessionCards(
  scope: { deckId: number } | { folderId: number; userId: number },
  tags: string[],
  suspended: boolean,
  mode: ReviewMode,
) {
  await ensureBackSchedules();
  const now = new Date().toISOString();
  const fronts = mode === "back" ? [] : listDue("front", scope, tags, suspended, now);
  const backs = mode === "front" ? [] : listDue("back", scope, tags, suspended, now);
  const frontOrder = new Map(fronts.map((row, index) => [row.id, index]));
  const backOrder = new Map(backs.map((row, index) => [row.id, index]));
  const deckById = new Map<number, number>();
  for (const row of [...fronts, ...backs]) deckById.set(row.id, row.deckId);
  const ids = [...deckById.keys()];
  if (ids.length === 0) return [];
  const fieldsByDeck = new Map<number, FieldRow[]>();
  for (const deckId of new Set(deckById.values())) fieldsByDeck.set(deckId, listFieldRows(deckId));
  const values = loadValues(ids);
  const tagMap = loadTags(ids);
  return ids.map((id) =>
    toSessionCard(id, fieldsByDeck.get(deckById.get(id) ?? 0) ?? [], values.get(id) ?? new Map(), tagMap.get(id) ?? [], {
      dueFront: frontOrder.has(id),
      dueBack: backOrder.has(id),
      frontOrder: frontOrder.get(id) ?? 0,
      backOrder: backOrder.get(id) ?? 0,
    }),
  );
}

export async function getDeckPage(deckId: number) {
  const deck = await findDeck(deckId);
  if (!deck) return null;
  const now = new Date().toISOString();
  const fields = listFieldRows(deckId).map(toFieldItem);
  const tags = getDb()
    .prepare(
      `SELECT t.name, COUNT(c.id) AS cardCount
       FROM tags t
       LEFT JOIN card_tags ct ON ct.tag_id = t.id
       LEFT JOIN cards c ON c.id = ct.card_id AND c.suspended = 0
       WHERE t.deck_id = ?
       GROUP BY t.id
       ORDER BY t.name COLLATE NOCASE`,
    )
    .all(deckId) as TagItem[];
  const rows = getDb()
    .prepare(
      `SELECT c.id, c.state, c.suspended, c.due_at AS dueAt,
              (SELECT cv.value
               FROM card_values cv
               JOIN fields f ON f.id = cv.field_id
               WHERE cv.card_id = c.id AND f.side IN ('front', 'both')
               ORDER BY f.position
               LIMIT 1) AS preview
       FROM cards c
       WHERE c.deck_id = ?
       ORDER BY c.suspended, c.id`,
    )
    .all(deckId) as { id: number; state: number; suspended: number; dueAt: string; preview: string | null }[];
  const tagMap = loadTags(rows.map((row) => row.id));
  const cards: CardSummary[] = rows.map((row) => ({
    id: row.id,
    state: row.state,
    dueAt: row.dueAt,
    suspended: row.suspended === 1,
    preview: cardPreview(row.preview ?? "") || "Пустая карточка",
    tags: tagMap.get(row.id) ?? [],
  }));
  return {
    deck: {
      id: deck.id,
      name: deck.name,
      folderId: deck.folder_id,
      archived: deck.archived_at != null || deck.folder_archived_at != null,
    },
    fields,
    tags,
    cards,
    folders: await listFolders(),
    newCount: cards.filter((card) => !card.suspended && card.state === 0).length,
    dueCount: cards.filter((card) => !card.suspended && card.state !== 0 && card.dueAt <= now).length,
    suspendedCount: cards.filter((card) => card.suspended).length,
  };
}

export async function getCardEditor(cardId: number) {
  const userId = await requireUserId();
  const card = getDb()
    .prepare(
      `SELECT c.id, c.deck_id
       FROM cards c
       JOIN decks d ON d.id = c.deck_id
       WHERE c.id = ? AND d.user_id = ?`,
    )
    .get(cardId, userId) as { id: number; deck_id: number } | undefined;
  if (!card) return null;
  const deck = await requireDeck(card.deck_id);
  const fields = listFieldRows(deck.id);
  const values = loadValues([card.id]).get(card.id) ?? new Map<number, string>();
  return {
    deck: { id: deck.id, name: deck.name },
    cardId: card.id,
    fields: fields.map(toFieldItem),
    values: Object.fromEntries(fields.map((field) => [field.id, values.get(field.id) ?? ""])),
    tags: (loadTags([card.id]).get(card.id) ?? []).join(", "),
  };
}

export async function getNewCardPage(deckId: number) {
  const deck = await findDeck(deckId);
  if (!deck) return null;
  return {
    deck: { id: deck.id, name: deck.name },
    fields: listFieldRows(deckId).map(toFieldItem),
  };
}

export async function getReviewSession(deckId: number, tags: string[], suspended: boolean, mode: ReviewMode | null) {
  const deck = await findDeck(deckId);
  if (!deck) return null;
  const cards = mode ? await loadSessionCards({ deckId }, suspended ? [] : tags, suspended, mode) : [];
  return {
    deck: { id: deck.id, name: deck.name },
    cards,
  };
}

export async function getFolderReviewSession(folderId: number, mode: ReviewMode | null) {
  const userId = await requireUserId();
  const folder = getDb()
    .prepare(`SELECT id, name FROM folders WHERE id = ? AND user_id = ? AND archived_at IS NULL`)
    .get(folderId, userId) as FolderItem | undefined;
  if (!folder) return null;
  const cards = mode ? await loadSessionCards({ folderId: folder.id, userId }, [], false, mode) : [];
  return { folder, cards };
}

export async function setCardSuspended(cardId: number, suspended: boolean) {
  const card = await requireCard(cardId);
  getDb()
    .prepare(`UPDATE cards SET suspended = ? WHERE id = ?`)
    .run(suspended ? 1 : 0, card.id);
  return card.deck_id;
}

export async function unsuspendDeck(deckId: number) {
  await requireDeck(deckId);
  getDb().prepare(`UPDATE cards SET suspended = 0 WHERE deck_id = ? AND suspended = 1`).run(deckId);
}

export async function reviewCard(cardId: number, rating: 1 | 3, direction: CardDirection) {
  if (rating !== 1 && rating !== 3) throw new AppError("Неизвестная оценка");
  if (direction !== "front" && direction !== "back") throw new AppError("Неизвестная сторона");
  await ensureBackSchedules();
  const card = await requireCard(cardId);
  const now = new Date();
  const before = direction === "back" ? card.back_fsrs_json : card.fsrs_json;
  const next = await scheduleCard(reviveCard(before), rating, now);
  const db = getDb();
  const logId = db.transaction(() => {
    const log = db
      .prepare(`INSERT INTO review_logs (card_id, rating, reviewed_at, before_json, direction) VALUES (?, ?, ?, ?, ?)`)
      .run(card.id, rating, now.toISOString(), before, direction);
    if (direction === "back") {
      db.prepare(`UPDATE cards SET back_due_at = ?, back_state = ?, back_fsrs_json = ? WHERE id = ?`).run(
        next.dueAt,
        next.state,
        JSON.stringify(next),
        card.id,
      );
    } else {
      db.prepare(`UPDATE cards SET due_at = ?, state = ?, fsrs_json = ? WHERE id = ?`).run(
        next.dueAt,
        next.state,
        JSON.stringify(next),
        card.id,
      );
    }
    return Number(log.lastInsertRowid);
  })();
  return { logId, dueAt: new Date(next.dueAt).getTime(), deckId: card.deck_id };
}

export async function gradePreview(cardId: number, direction: CardDirection) {
  if (direction !== "front" && direction !== "back") throw new AppError("Неизвестная сторона");
  await ensureBackSchedules();
  const card = await requireCard(cardId);
  const json = direction === "back" ? card.back_fsrs_json : card.fsrs_json;
  return previewGrades(reviveCard(json), new Date());
}

export async function undoReview(logId: number) {
  const userId = await requireUserId();
  const db = getDb();
  const log = db
    .prepare(
      `SELECT l.id, l.card_id, l.before_json, l.direction
       FROM review_logs l
       JOIN cards c ON c.id = l.card_id
       JOIN decks d ON d.id = c.deck_id
       WHERE l.id = ? AND d.user_id = ?`,
    )
    .get(logId, userId) as { id: number; card_id: number; before_json: string; direction: string } | undefined;
  if (!log) throw new AppError("Нечего отменять");
  const latest = db.prepare(`SELECT MAX(id) AS id FROM review_logs WHERE card_id = ?`).get(log.card_id) as {
    id: number;
  };
  if (latest.id !== log.id) throw new AppError("Можно отменить только последний ответ по этой карточке");
  const stored = JSON.parse(log.before_json) as { dueAt: string; state: number };
  db.transaction(() => {
    if (log.direction === "back") {
      db.prepare(`UPDATE cards SET back_due_at = ?, back_state = ?, back_fsrs_json = ? WHERE id = ?`).run(
        stored.dueAt,
        stored.state,
        log.before_json,
        log.card_id,
      );
    } else {
      db.prepare(`UPDATE cards SET due_at = ?, state = ?, fsrs_json = ? WHERE id = ?`).run(
        stored.dueAt,
        stored.state,
        log.before_json,
        log.card_id,
      );
    }
    db.prepare(`DELETE FROM review_logs WHERE id = ?`).run(log.id);
  })();
  return log.card_id;
}

function cleanActivityName(name: string) {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new AppError("Введите название");
  if (clean.length > 80) throw new AppError("Название слишком длинное");
  return clean;
}

function cleanActivitySeconds(seconds: number) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 24 * 60 * 60) throw new AppError("Некорректное время");
  return seconds;
}

function parseInstant(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError("Некорректная дата");
  return date.toISOString();
}

type ActivityGoal = { min: number; target: number; max: number };

type ActivityRow = {
  id: number;
  name: string;
  goalMin: number | null;
  goalTarget: number | null;
  goalMax: number | null;
};

function presentActivity(row: ActivityRow) {
  const goal =
    row.goalMin != null && row.goalTarget != null && row.goalMax != null
      ? { min: row.goalMin, target: row.goalTarget, max: row.goalMax }
      : null;
  return { id: row.id, name: row.name, goal };
}

const activitySelect = `SELECT id, name, goal_min_seconds AS goalMin, goal_target_seconds AS goalTarget, goal_max_seconds AS goalMax`;

function cleanGoalMinutes(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 168 * 60) throw new AppError("Цель от 1 до 10080 минут");
  return minutes * 60;
}

function cleanGoal(goal: ActivityGoal | null) {
  if (!goal) return null;
  const min = cleanGoalMinutes(goal.min);
  const target = cleanGoalMinutes(goal.target);
  const max = cleanGoalMinutes(goal.max);
  if (min > target || target > max) throw new AppError("Минимум не больше 100%, 100% не больше максимума");
  return { min, target, max };
}

export async function listActivities() {
  const userId = await requireUserId();
  const rows = getDb()
    .prepare(
      `${activitySelect}
       FROM activities
       WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY position, id DESC`,
    )
    .all(userId) as ActivityRow[];
  return rows.map(presentActivity);
}

export async function createActivity(name: string) {
  const userId = await requireUserId();
  const clean = cleanActivityName(name);
  const db = getDb();
  const top = db
    .prepare(`SELECT COALESCE(MIN(position), 0) AS pos FROM activities WHERE user_id = ? AND deleted_at IS NULL`)
    .get(userId) as { pos: number };
  const result = db
    .prepare(`INSERT INTO activities (user_id, name, position, created_at) VALUES (?, ?, ?, ?)`)
    .run(userId, clean, Number(top.pos) - 1, new Date().toISOString());
  return { id: Number(result.lastInsertRowid), name: clean, goal: null };
}

export async function shiftActivity(id: number, direction: -1 | 1) {
  const userId = await requireUserId();
  const db = getDb();
  const activities = db
    .prepare(`SELECT id FROM activities WHERE user_id = ? AND deleted_at IS NULL ORDER BY position, id DESC`)
    .all(userId) as { id: number }[];
  const index = activities.findIndex((item) => item.id === id);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= activities.length) return;
  const ids = activities.map((item) => item.id);
  const swapped = ids[index];
  ids[index] = ids[next];
  ids[next] = swapped;
  const update = db.prepare(`UPDATE activities SET position = ? WHERE id = ? AND user_id = ?`);
  db.transaction(() => {
    ids.forEach((activityId, position) => update.run(position, activityId, userId));
  })();
}

export async function updateActivity(id: number, name: string, goal: ActivityGoal | null) {
  const userId = await requireUserId();
  const clean = cleanActivityName(name);
  const stored = cleanGoal(goal);
  const result = getDb()
    .prepare(
      `UPDATE activities
       SET name = ?, goal_min_seconds = ?, goal_target_seconds = ?, goal_max_seconds = ?
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    )
    .run(clean, stored?.min ?? null, stored?.target ?? null, stored?.max ?? null, id, userId);
  if (result.changes === 0) throw new AppError("Активность не найдена");
  return presentActivity({
    id,
    name: clean,
    goalMin: stored?.min ?? null,
    goalTarget: stored?.target ?? null,
    goalMax: stored?.max ?? null,
  });
}

export async function deleteActivity(id: number) {
  const userId = await requireUserId();
  const result = getDb()
    .prepare(`UPDATE activities SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
    .run(new Date().toISOString(), id, userId);
  if (result.changes === 0) throw new AppError("Активность не найдена");
}

export async function logActivityTime(activityId: number, seconds: number, endedAt?: string) {
  const userId = await requireUserId();
  const duration = cleanActivitySeconds(seconds);
  const ended = endedAt ? parseInstant(endedAt) : new Date().toISOString();
  const earliest = new Date("2000-01-01T00:00:00.000Z").getTime();
  const latest = Date.now() + 24 * 60 * 60 * 1000;
  if (new Date(ended).getTime() < earliest || new Date(ended).getTime() > latest) throw new AppError("Некорректная дата");
  const activity = getDb()
    .prepare(`SELECT id FROM activities WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
    .get(activityId, userId) as { id: number } | undefined;
  if (!activity) throw new AppError("Активность не найдена");
  getDb()
    .prepare(`INSERT INTO activity_logs (user_id, activity_id, seconds, ended_at) VALUES (?, ?, ?, ?)`)
    .run(userId, activity.id, duration, ended);
}

export async function activityWeek(from: string, to: string) {
  const userId = await requireUserId();
  const start = parseInstant(from);
  const end = parseInstant(to);
  if (start >= end) throw new AppError("Некорректный период");
  return getDb()
    .prepare(
      `SELECT activity_id AS id, SUM(seconds) AS seconds
       FROM activity_logs
       WHERE user_id = ? AND ended_at >= ? AND ended_at < ?
       GROUP BY activity_id`,
    )
    .all(userId, start, end) as { id: number; seconds: number }[];
}

export async function activityGoalHistory() {
  const userId = await requireUserId();
  const db = getDb();
  const activities = db
    .prepare(
      `SELECT id, name, deleted_at AS deletedAt,
              goal_min_seconds AS goalMin, goal_target_seconds AS goalTarget, goal_max_seconds AS goalMax
       FROM activities
       WHERE user_id = ? AND goal_min_seconds IS NOT NULL AND goal_target_seconds IS NOT NULL AND goal_max_seconds IS NOT NULL
       ORDER BY position, id DESC`,
    )
    .all(userId) as {
    id: number;
    name: string;
    deletedAt: string | null;
    goalMin: number;
    goalTarget: number;
    goalMax: number;
  }[];
  const logs = db
    .prepare(
      `SELECT activity_id AS activityId, seconds, ended_at AS endedAt
       FROM activity_logs
       WHERE user_id = ?`,
    )
    .all(userId) as { activityId: number; seconds: number; endedAt: string }[];
  return {
    activities: activities.map((row) => ({
      id: row.id,
      name: row.name,
      deleted: row.deletedAt != null,
      goal: { min: row.goalMin, target: row.goalTarget, max: row.goalMax },
    })),
    logs,
  };
}

export async function activityReport(from: string, to: string) {
  const userId = await requireUserId();
  const start = parseInstant(from);
  const end = parseInstant(to);
  if (start >= end) throw new AppError("Некорректный период");
  const db = getDb();
  const totals = db
    .prepare(
      `SELECT a.id, a.name, a.deleted_at AS deletedAt, SUM(l.seconds) AS seconds
       FROM activity_logs l
       JOIN activities a ON a.id = l.activity_id
       WHERE l.user_id = ? AND l.ended_at >= ? AND l.ended_at < ?
       GROUP BY a.id
       ORDER BY seconds DESC, a.name COLLATE NOCASE`,
    )
    .all(userId, start, end) as { id: number; name: string; deletedAt: string | null; seconds: number }[];
  const logs = db
    .prepare(
      `SELECT l.id, l.activity_id AS activityId, a.name, a.deleted_at AS deletedAt, l.seconds, l.ended_at AS endedAt
       FROM activity_logs l
       JOIN activities a ON a.id = l.activity_id
       WHERE l.user_id = ? AND l.ended_at >= ? AND l.ended_at < ?
       ORDER BY l.ended_at DESC, l.id DESC`,
    )
    .all(userId, start, end) as {
      id: number;
      activityId: number;
      name: string;
      deletedAt: string | null;
      seconds: number;
      endedAt: string;
    }[];
  return {
    totals: totals.map((row) => ({ id: row.id, name: row.name, deleted: row.deletedAt != null, seconds: row.seconds })),
    logs: logs.map((row) => ({
      id: row.id,
      activityId: row.activityId,
      name: row.name,
      deleted: row.deletedAt != null,
      seconds: row.seconds,
      endedAt: row.endedAt,
    })),
  };
}

export async function updateActivityLog(id: number, seconds: number, endedAt: string) {
  const userId = await requireUserId();
  const duration = cleanActivitySeconds(seconds);
  const ended = parseInstant(endedAt);
  const earliest = new Date("2000-01-01T00:00:00.000Z").getTime();
  const latest = Date.now() + 24 * 60 * 60 * 1000;
  if (new Date(ended).getTime() < earliest || new Date(ended).getTime() > latest) throw new AppError("Некорректная дата");
  const result = getDb()
    .prepare(`UPDATE activity_logs SET seconds = ?, ended_at = ? WHERE id = ? AND user_id = ?`)
    .run(duration, ended, id, userId);
  if (result.changes === 0) throw new AppError("Запись не найдена");
}

export async function deleteActivityLog(id: number) {
  const userId = await requireUserId();
  const result = getDb().prepare(`DELETE FROM activity_logs WHERE id = ? AND user_id = ?`).run(id, userId);
  if (result.changes === 0) throw new AppError("Запись не найдена");
}

export type ReviewActivityScope = "deck" | "folder";

async function requireReviewScope(scope: ReviewActivityScope, scopeId: number) {
  if (scope === "deck") await requireDeck(scopeId);
  else await requireFolder(scopeId);
}

export async function reviewActivityDefault(scope: ReviewActivityScope, scopeId: number) {
  const userId = await requireUserId();
  await requireReviewScope(scope, scopeId);
  const row = getDb()
    .prepare(
      `SELECT a.id
       FROM review_activities r
       JOIN activities a ON a.id = r.activity_id
       WHERE r.user_id = ? AND r.scope = ? AND r.scope_id = ? AND a.user_id = ? AND a.deleted_at IS NULL`,
    )
    .get(userId, scope, scopeId, userId) as { id: number } | undefined;
  return row?.id ?? null;
}

export async function rememberReviewActivity(
  scope: ReviewActivityScope,
  scopeId: number,
  activityId: number | null,
) {
  const userId = await requireUserId();
  await requireReviewScope(scope, scopeId);
  if (activityId != null) {
    const activity = getDb()
      .prepare(`SELECT id FROM activities WHERE id = ? AND user_id = ? AND deleted_at IS NULL`)
      .get(activityId, userId) as { id: number } | undefined;
    if (!activity) throw new AppError("Активность не найдена");
  }
  getDb()
    .prepare(
      `INSERT INTO review_activities (user_id, scope, scope_id, activity_id)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, scope, scope_id) DO UPDATE SET activity_id = excluded.activity_id`,
    )
    .run(userId, scope, scopeId, activityId);
}

export async function finishReviewStudy(
  scope: ReviewActivityScope,
  scopeId: number,
  activityId: number | null,
  seconds: number,
) {
  await rememberReviewActivity(scope, scopeId, activityId);
  if (activityId == null) return;
  const duration = Math.min(Math.max(0, Math.round(seconds)), 24 * 60 * 60);
  if (duration < 1) return;
  await logActivityTime(activityId, duration);
}
