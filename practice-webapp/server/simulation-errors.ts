import type { DatabaseSync } from "node:sqlite";

// Index submitted snapshots, including regrades made from a separate SQLite connection.
export function installSimulationEvidence(db: DatabaseSync) {
  const answeredInstalled = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE name='simulation_answered_items'",
    )
    .get();
  const installed = db
    .prepare("SELECT 1 FROM sqlite_master WHERE name='simulation_wrong_items'")
    .get();
  db.exec(`
    CREATE TABLE IF NOT EXISTS simulation_sessions (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS simulation_question_map (
      paper_id TEXT NOT NULL, source_id TEXT NOT NULL, question_id TEXT NOT NULL REFERENCES questions(id),
      PRIMARY KEY(paper_id,source_id)
    );
    CREATE INDEX IF NOT EXISTS simulation_map_question ON simulation_question_map(question_id);
    CREATE TABLE IF NOT EXISTS simulation_wrong_items (
      run_id TEXT NOT NULL, number INTEGER NOT NULL, paper_id TEXT NOT NULL, source_id TEXT NOT NULL,
      title TEXT NOT NULL, subject TEXT NOT NULL, submitted_at INTEGER NOT NULL, PRIMARY KEY(run_id,number)
    );
    CREATE TABLE IF NOT EXISTS simulation_answered_items (
      run_id TEXT NOT NULL, number INTEGER NOT NULL, paper_id TEXT NOT NULL, source_id TEXT NOT NULL,
      snapshot_id TEXT, correct INTEGER, submitted_at INTEGER NOT NULL, PRIMARY KEY(run_id,number)
    );
    CREATE INDEX IF NOT EXISTS simulation_answered_source ON simulation_answered_items(paper_id,source_id);
    CREATE INDEX IF NOT EXISTS simulation_wrong_source ON simulation_wrong_items(paper_id,source_id);
  `);
  const wrongs = (id: string, body: string, from: string) => `
    INSERT INTO simulation_wrong_items(run_id,number,paper_id,source_id,title,subject,submitted_at)
    SELECT ${id}, json_extract(q.value,'$.number'), json_extract(${body},'$.paperId'),
      json_extract(q.value,'$.sourceId'), json_extract(${body},'$.title'), json_extract(q.value,'$.subject'), json_extract(${body},'$.submittedAt')
    FROM ${from}json_each(${body},'$.paper.questions') q JOIN json_each(${body},'$.result.items') grade
      ON json_extract(q.value,'$.number')=json_extract(grade.value,'$.number')
    WHERE json_extract(${body},'$.status')='submitted' AND json_type(grade.value,'$.correct')='false';`;
  const answered = (id: string, body: string, from: string) => `
    INSERT INTO simulation_answered_items(run_id,number,paper_id,source_id,snapshot_id,correct,submitted_at)
    SELECT ${id}, sel.key, json_extract(${body},'$.paperId'), COALESCE(json_extract(q.value,'$.sourceId'),''), json_extract(q.value,'$.questionId'),
      json_extract(grade.value,'$.correct'), json_extract(${body},'$.submittedAt')
    FROM ${from}json_each(${body},'$.selections') sel JOIN json_each(${body},'$.paper.questions') q
      ON json_extract(q.value,'$.number')=CAST(sel.key AS INTEGER)
    JOIN json_each(${body},'$.result.items') grade ON json_extract(grade.value,'$.number')=CAST(sel.key AS INTEGER)
    WHERE json_extract(${body},'$.status')='submitted' AND json_array_length(sel.value)>0
      AND (json_extract(q.value,'$.type')!='ordered' OR (json_array_length(sel.value)=3 AND
        NOT EXISTS (SELECT 1 FROM json_each(sel.value) WHERE value IS NULL OR value='')));`;
  for (const [prefix, insert, exists] of [
    ["simulation_wrong", wrongs, installed],
    ["simulation_answered", answered, answeredInstalled],
  ] as const) {
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS ${prefix}_submit AFTER INSERT ON simulation_sessions
      WHEN json_extract(NEW.body,'$.status')='submitted' BEGIN ${insert("NEW.id", "NEW.body", "")} END;
      CREATE TRIGGER IF NOT EXISTS ${prefix}_regrade AFTER UPDATE OF body ON simulation_sessions
      WHEN json_extract(NEW.body,'$.status')='submitted' OR json_extract(OLD.body,'$.status')='submitted' BEGIN
        DELETE FROM ${prefix}_items WHERE run_id=OLD.id;
        ${insert("NEW.id", "NEW.body", "")} END;
      CREATE TRIGGER IF NOT EXISTS ${prefix}_remove AFTER DELETE ON simulation_sessions BEGIN
        DELETE FROM ${prefix}_items WHERE run_id=OLD.id; END;
    `);
    if (!exists) db.exec(insert("s.id", "s.body", "simulation_sessions s, "));
  }
}
