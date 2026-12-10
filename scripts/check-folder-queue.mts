import Database from "better-sqlite3";
import path from "node:path";
import { createNewCard, reviveCard, scheduleCard } from "../lib/scheduler.ts";

type Scope = { deckId: number } | { folderId: number; userId: number };
type Direction = "front" | "back";

function listDue(db: Database.Database, direction: Direction, scope: Scope, now: string) {
  const dueColumn = direction === "back" ? "c.back_due_at" : "c.due_at";
  const stateColumn = direction === "back" ? "c.back_state" : "c.state";
  const order = `ORDER BY CASE ${stateColumn} WHEN 1 THEN 0 WHEN 3 THEN 0 WHEN 2 THEN 1 ELSE 2 END, ${dueColumn}, c.id`;
  const deckScope = "deckId" in scope;
  const from = deckScope ? `FROM cards c` : `FROM cards c JOIN decks d ON d.id = c.deck_id`;
  const scopeSql = deckScope ? `c.deck_id = ?` : `d.folder_id = ? AND d.user_id = ?`;
  const scopeArgs = deckScope ? [scope.deckId] : [scope.folderId, scope.userId];
  return db
    .prepare(
      `SELECT c.id ${from} WHERE ${scopeSql} AND c.suspended = 0 AND ${dueColumn} <= ? ${order}`,
    )
    .all(...scopeArgs, now) as { id: number }[];
}

function assertEqual(name: string, actual: number[], expected: number[]) {
  const same = actual.length === expected.length && actual.every((id, index) => id === expected[index]);
  if (!same) throw new Error(`${name}: ${actual.join(",")} !== ${expected.join(",")}`);
  console.log(`ok ${name}: ${actual.join(",")}`);
}

function memoryQueue() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE decks (id INTEGER PRIMARY KEY, user_id INTEGER, folder_id INTEGER, name TEXT);
    CREATE TABLE cards (
      id INTEGER PRIMARY KEY,
      deck_id INTEGER,
      suspended INTEGER,
      due_at TEXT,
      state INTEGER,
      back_due_at TEXT,
      back_state INTEGER
    );
    INSERT INTO decks (id, user_id, folder_id, name) VALUES
      (1, 1, 2, 'A'),
      (2, 1, 2, 'B'),
      (3, 1, 9, 'other');
    INSERT INTO cards (id, deck_id, suspended, due_at, state, back_due_at, back_state) VALUES
      (10, 1, 0, '2020-01-01', 1, '2020-05-01', 2),
      (11, 2, 0, '2020-01-02', 3, '2020-01-01', 1),
      (12, 1, 0, '2020-06-01', 2, '2020-01-03', 0),
      (13, 2, 0, '2020-03-01', 2, '2020-04-01', 2),
      (14, 1, 0, '2020-01-01', 0, '2020-01-01', 2),
      (15, 2, 0, '2020-02-01', 0, '2020-01-02', 3),
      (16, 1, 1, '2019-01-01', 2, '2019-01-01', 1),
      (17, 3, 0, '2019-01-01', 1, '2019-01-01', 1);
  `);
  const now = "2026-01-01T00:00:00.000Z";
  const folder = listDue(db, "front", { folderId: 2, userId: 1 }, now).map((row) => row.id);
  const merged = [1, 2]
    .flatMap((deckId) => listDue(db, "front", { deckId }, now))
    .map((row) => row.id)
    .sort((a, b) => {
      const rank = (id: number) => {
        const row = db.prepare(`SELECT state, due_at FROM cards WHERE id = ?`).get(id) as { state: number; due_at: string };
        const group = row.state === 1 || row.state === 3 ? 0 : row.state === 2 ? 1 : 2;
        return `${group}|${row.due_at}|${String(id).padStart(6, "0")}`;
      };
      return rank(a) < rank(b) ? -1 : 1;
    });
  assertEqual("folder front is one FSRS queue", folder, [10, 11, 13, 12, 14, 15]);
  assertEqual("folder front matches decks merged by schedule", folder, merged);
  const back = listDue(db, "back", { folderId: 2, userId: 1 }, now).map((row) => row.id);
  assertEqual("folder back uses its own schedule", back, [11, 15, 13, 10, 14, 12]);
  db.close();
}

async function directionsStayIndependent() {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const front = await createNewCard(now);
  const back = await createNewCard(now);
  const frontBefore = JSON.stringify(front);
  const nextBack = await scheduleCard(reviveCard(JSON.stringify(back)), 3, now);
  const nextFront = await scheduleCard(reviveCard(frontBefore), 1, now);
  if (JSON.stringify(front) !== frontBefore) throw new Error("scheduling back mutated the front object");
  if (nextBack.dueAt === front.dueAt && nextBack.state === front.state) throw new Error("back schedule did not move");
  if (nextFront.dueAt === nextBack.dueAt && nextFront.state === nextBack.state && nextFront.reps === nextBack.reps) {
    throw new Error("again and good produced the same card");
  }
  console.log(`ok directions independent: front due ${nextFront.dueAt}, back due ${nextBack.dueAt}`);
}

function liveQueues() {
  const file = path.join(process.cwd(), "data", "ankixd.sqlite");
  const db = new Database(file, { readonly: true, fileMustExist: true });
  const folders = db.prepare(`SELECT id, user_id, name FROM folders ORDER BY id`).all() as {
    id: number;
    user_id: number;
    name: string;
  }[];
  const now = new Date().toISOString();
  for (const folder of folders) {
    for (const direction of ["front", "back"] as const) {
      const folderIds = listDue(db, direction, { folderId: folder.id, userId: folder.user_id }, now).map((row) => row.id);
      const decks = db.prepare(`SELECT id FROM decks WHERE folder_id = ? AND user_id = ? ORDER BY position, id`).all(
        folder.id,
        folder.user_id,
      ) as { id: number }[];
      const perDeck = decks.flatMap((deck) => listDue(db, direction, { deckId: deck.id }, now).map((row) => row.id));
      const dueColumn = direction === "back" ? "back_due_at" : "due_at";
      const stateColumn = direction === "back" ? "back_state" : "state";
      const merged = [...perDeck].sort((a, b) => {
        const left = db.prepare(`SELECT ${stateColumn} AS state, ${dueColumn} AS due FROM cards WHERE id = ?`).get(a) as {
          state: number;
          due: string;
        };
        const right = db.prepare(`SELECT ${stateColumn} AS state, ${dueColumn} AS due FROM cards WHERE id = ?`).get(b) as {
          state: number;
          due: string;
        };
        const group = (state: number) => (state === 1 || state === 3 ? 0 : state === 2 ? 1 : 2);
        return group(left.state) - group(right.state) || left.due.localeCompare(right.due) || a - b;
      });
      assertEqual(`${folder.name} #${folder.id} ${direction} (${decks.length} decks)`, folderIds, merged);
    }
  }
  db.close();
}

memoryQueue();
await directionsStayIndependent();
liveQueues();
