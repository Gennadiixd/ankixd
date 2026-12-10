import Database from "better-sqlite3";
import { DefaultScheduler, Rating } from "ts-fsrs";

const dbFile = "/home/gennadii/develop/ankixd/data/ankixd.sqlite";

function listDue(db, direction, scope, now) {
  const dueColumn = direction === "back" ? "c.back_due_at" : "c.due_at";
  const stateColumn = direction === "back" ? "c.back_state" : "c.state";
  const order = `ORDER BY CASE ${stateColumn} WHEN 1 THEN 0 WHEN 3 THEN 0 WHEN 2 THEN 1 ELSE 2 END, ${dueColumn}, c.id`;
  const deckScope = "deckId" in scope;
  const from = deckScope ? `FROM cards c` : `FROM cards c JOIN decks d ON d.id = c.deck_id`;
  const scopeSql = deckScope ? `c.deck_id = ?` : `d.folder_id = ? AND d.user_id = ?`;
  const scopeArgs = deckScope ? [scope.deckId] : [scope.folderId, scope.userId];
  return db
    .prepare(`SELECT c.id ${from} WHERE ${scopeSql} AND c.suspended = 0 AND ${dueColumn} <= ? ${order}`)
    .all(...scopeArgs, now);
}

function assertEqual(name, actual, expected) {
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
  assertEqual("folder front is one FSRS queue", folder, [10, 11, 13, 12, 14, 15]);
  const back = listDue(db, "back", { folderId: 2, userId: 1 }, now).map((row) => row.id);
  assertEqual("folder back uses its own schedule", back, [11, 15, 14, 13, 10, 12]);
  db.close();
}

async function directionsStayIndependent() {
  const fsrs = await DefaultScheduler({
    version: "FSRS-7",
    desiredRetention: 0.9,
    enableFuzz: false,
    enableShortTerm: true,
  });
  const now = new Date("2026-01-01T00:00:00.000Z");
  const front = fsrs.newCard({ now });
  const back = fsrs.newCard({ now });
  const frontDue = front.dueAt.getTime();
  const frontState = front.state;
  const reviewedBack = fsrs.review({ card: back, grade: Rating.Good, now }).card;
  const reviewedFront = fsrs.review({ card: front, grade: Rating.Again, now }).card;
  if (front.dueAt.getTime() !== frontDue || front.state !== frontState) {
    throw new Error("reviewing the back card changed the front card");
  }
  if (reviewedBack.dueAt.getTime() === reviewedFront.dueAt.getTime()) {
    throw new Error("again and good landed on the same due time");
  }
  console.log(
    `ok directions independent: again ${reviewedFront.dueAt.toISOString()}, good ${reviewedBack.dueAt.toISOString()}`,
  );
}

function liveQueues() {
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  const folders = db.prepare(`SELECT id, user_id, name FROM folders ORDER BY id`).all();
  const now = new Date().toISOString();
  for (const folder of folders) {
    for (const direction of ["front", "back"]) {
      const folderIds = listDue(db, direction, { folderId: folder.id, userId: folder.user_id }, now).map((row) => row.id);
      const decks = db
        .prepare(`SELECT id, name FROM decks WHERE folder_id = ? AND user_id = ? ORDER BY position, id`)
        .all(folder.id, folder.user_id);
      const perDeck = decks.flatMap((deck) => listDue(db, direction, { deckId: deck.id }, now).map((row) => row.id));
      const dueColumn = direction === "back" ? "back_due_at" : "due_at";
      const stateColumn = direction === "back" ? "back_state" : "state";
      const merged = [...perDeck].sort((a, b) => {
        const left = db.prepare(`SELECT ${stateColumn} AS state, ${dueColumn} AS due FROM cards WHERE id = ?`).get(a);
        const right = db.prepare(`SELECT ${stateColumn} AS state, ${dueColumn} AS due FROM cards WHERE id = ?`).get(b);
        const group = (state) => (state === 1 || state === 3 ? 0 : state === 2 ? 1 : 2);
        return group(left.state) - group(right.state) || left.due.localeCompare(right.due) || a - b;
      });
      const outside = db
        .prepare(
          `SELECT c.id FROM cards c JOIN decks d ON d.id = c.deck_id
           WHERE c.id IN (${folderIds.length ? folderIds.map(() => "?").join(",") : "NULL"})
             AND (d.folder_id IS NOT ? OR d.user_id IS NOT ?)`,
        )
        .all(...folderIds, folder.id, folder.user_id);
      if (outside.length > 0) throw new Error(`${folder.name} included cards from outside the folder`);
      assertEqual(
        `${folder.name} #${folder.id} ${direction}, decks ${decks.length}, due ${folderIds.length}`,
        folderIds,
        merged,
      );
    }
  }
  db.close();
}

memoryQueue();
await directionsStayIndependent();
liveQueues();
