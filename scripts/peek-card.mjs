import Database from "better-sqlite3";

const text = process.argv[2];
const db = new Database("/home/gennadii/develop/ankixd/data/ankixd.sqlite", { readonly: true, fileMustExist: true });
const rows = db
  .prepare(
    `SELECT c.id, c.due_at, c.state, c.back_due_at, c.back_state,
            (SELECT COUNT(*) FROM review_logs l WHERE l.card_id = c.id) AS logs,
            (SELECT MAX(id) FROM review_logs l WHERE l.card_id = c.id) AS last_log
     FROM cards c
     JOIN card_values v ON v.card_id = c.id
     WHERE v.value = ?`,
  )
  .all(text);
console.log(JSON.stringify(rows));
db.close();
