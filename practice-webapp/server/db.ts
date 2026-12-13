import { installSimulationEvidence } from "./simulation-errors.ts";
import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const MAX_DATABASE_SCHEMA_VERSION = 6;

export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);
    INSERT INTO schema_version SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM schema_version);`);
  const version = db.prepare("SELECT version FROM schema_version").get()!
    .version as number;
  if (version > MAX_DATABASE_SCHEMA_VERSION) {
    db.close();
    throw new Error(
      `数据库版本 ${version} 比当前应用更新，请使用新版应用打开。`,
    );
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY, body TEXT NOT NULL, revision TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS questions_active ON questions(active);
    CREATE TABLE IF NOT EXISTS question_revisions (
      question_id TEXT NOT NULL REFERENCES questions(id), revision TEXT NOT NULL,
      body TEXT NOT NULL, imported_at TEXT NOT NULL, PRIMARY KEY(question_id, revision)
    );
    INSERT OR IGNORE INTO question_revisions(question_id,revision,body,imported_at)
      SELECT id,revision,body,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM questions;
    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, question_id TEXT NOT NULL REFERENCES questions(id),
      request_id TEXT NOT NULL UNIQUE, selected TEXT NOT NULL, correct INTEGER,
      mode TEXT NOT NULL CHECK(mode IN ('practice','correction')), created_at TEXT NOT NULL,
      duration_ms INTEGER NOT NULL, question_revision TEXT NOT NULL, answer_snapshot TEXT NOT NULL,
      CHECK(correct IS NULL OR correct IN (0,1))
    );
    CREATE INDEX IF NOT EXISTS attempts_question ON attempts(question_id, id);
    CREATE INDEX IF NOT EXISTS attempts_created ON attempts(created_at);
    CREATE TABLE IF NOT EXISTS question_state (
      question_id TEXT PRIMARY KEY REFERENCES questions(id), favorite INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0, first_answer TEXT, first_correct INTEGER,
      last_correct INTEGER, wrong INTEGER NOT NULL DEFAULT 0, corrected INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '', last_attempt_at TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS codex_jobs (
      id TEXT PRIMARY KEY, status TEXT NOT NULL, output TEXT NOT NULL DEFAULT '', error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS practice_rounds (
      id TEXT PRIMARY KEY, start_request_id TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL, start_parameters TEXT NOT NULL, parameters TEXT NOT NULL, title TEXT NOT NULL, scope_labels TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed')),
      current_position INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_opened_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS practice_round_items (
      round_id TEXT NOT NULL REFERENCES practice_rounds(id), position INTEGER NOT NULL,
      question_id TEXT NOT NULL REFERENCES questions(id), selected TEXT NOT NULL DEFAULT '[]', note TEXT,
      question_revision TEXT, request_id TEXT NOT NULL, elapsed_ms INTEGER NOT NULL DEFAULT 0,
      phase TEXT NOT NULL DEFAULT 'answer' CHECK(phase IN ('answer','feedback')),
      attempt_id INTEGER REFERENCES attempts(id),
      PRIMARY KEY(round_id,position), UNIQUE(round_id,question_id)
    );
    CREATE INDEX IF NOT EXISTS practice_rounds_resume ON practice_rounds(status,last_opened_at);
    CREATE INDEX IF NOT EXISTS practice_round_items_question ON practice_round_items(question_id);
    CREATE TABLE IF NOT EXISTS practice_round_deletions (
      start_request_id TEXT PRIMARY KEY, deleted_at TEXT NOT NULL
    );
    -- Additive module: old compatible releases leave this table untouched.
    CREATE TABLE IF NOT EXISTS mock_exams (
      id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS simulation_paper_titles (paper_id TEXT PRIMARY KEY, title TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS external_error_links (
      exam_id TEXT NOT NULL REFERENCES mock_exams(id), wrong_id TEXT NOT NULL,
      question_id TEXT NOT NULL REFERENCES questions(id), exam_date TEXT NOT NULL, linked_at TEXT NOT NULL,
      PRIMARY KEY(exam_id,wrong_id)
    );
    CREATE INDEX IF NOT EXISTS external_error_links_question ON external_error_links(question_id,exam_date);
    UPDATE schema_version SET version=MAX(version,2);
    `);
    installSimulationEvidence(db);
    if (
      !db
        .prepare("PRAGMA table_info(attempts)")
        .all()
        .some((c) => c.name === "grading_revision")
    )
      db.exec("ALTER TABLE attempts ADD COLUMN grading_revision TEXT");
    // Older additive versions may have created the evidence index without its time anchor.
    if (
      !db
        .prepare("PRAGMA table_info(external_error_links)")
        .all()
        .some((c) => c.name === "linked_at")
    ) {
      db.exec(
        "ALTER TABLE external_error_links ADD COLUMN linked_at TEXT NOT NULL DEFAULT ''",
      );
      db.prepare(
        "UPDATE external_error_links SET linked_at=? WHERE linked_at=''",
      ).run(new Date().toISOString());
    }
    // Additive columns preserve existing practice rounds and drafts.
    if (
      !db
        .prepare("PRAGMA table_info(practice_rounds)")
        .all()
        .some((c) => c.name === "activity")
    )
      db.exec(
        "ALTER TABLE practice_rounds ADD COLUMN activity TEXT NOT NULL DEFAULT 'practice' CHECK(activity IN ('practice','recitation'))",
      );
    if (
      !db
        .prepare("PRAGMA table_info(practice_round_items)")
        .all()
        .some((c) => c.name === "reviewed_at")
    )
      db.exec("ALTER TABLE practice_round_items ADD COLUMN reviewed_at TEXT");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  return db;
}

export async function backupDatabase(
  db: DatabaseSync,
  path: string,
): Promise<void> {
  await backup(db, path);
}

export function transaction<T>(db: DatabaseSync, action: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = action();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
