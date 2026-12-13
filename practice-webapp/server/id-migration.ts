import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import type { Question } from "../shared/types.ts";
import { MAX_DATABASE_SCHEMA_VERSION, transaction } from "./db.ts";
import { normalizeQuestionBanks } from "../shared/question-banks.ts";

export interface QuestionIdMigrationEntry {
  oldId: string;
  newId: string;
  oldMarkdownPath?: string;
  newMarkdownPath?: string;
}
export interface QuestionIdMigration {
  version: string;
  schemaVersion?: number;
  mergeExisting?: boolean;
  entries: QuestionIdMigrationEntry[];
}
interface AppliedEntry extends QuestionIdMigrationEntry {
  revisions: Record<string, string>;
}
interface MigrationJournal {
  version: string;
  appliedAt: string;
  entries: AppliedEntry[];
}
type Row = Record<string, any>;
const journalPrefix = "_questionIdMigration:";
const hash = (body: string): string =>
  createHash("sha256").update(body).digest("hex").slice(0, 16);

export function questionIdReferenceRewriter(
  entries: QuestionIdMigrationEntry[],
): (text: string) => string {
  if (!entries.length) return (text) => text;
  const mapped = new Map(entries.map((entry) => [entry.oldId, entry.newId]));
  const pattern = new RegExp(
    `(?<![a-zA-Z0-9_-])(?:${entries
      .map((entry) => entry.oldId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|")})(?![a-zA-Z0-9_-])`,
    "g",
  );
  return (text) => text.replace(pattern, (id) => mapped.get(id)!);
}

export function readQuestionIdMigration(path: string): QuestionIdMigration {
  return validateQuestionIdMigration(JSON.parse(readFileSync(path, "utf8")));
}
export function validateQuestionIdMigration(
  value: unknown,
): QuestionIdMigration {
  const migration = value as QuestionIdMigration | null;
  if (
    !migration ||
    typeof migration.version !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,100}$/.test(migration.version) ||
    !Array.isArray(migration.entries) ||
    (migration.mergeExisting !== undefined &&
      typeof migration.mergeExisting !== "boolean") ||
    (migration.schemaVersion !== undefined &&
      (!Number.isInteger(migration.schemaVersion) ||
        migration.schemaVersion < 3 ||
        migration.schemaVersion > MAX_DATABASE_SCHEMA_VERSION))
  )
    throw new Error("题号迁移清单格式无效");
  const oldIds = new Set<string>();
  const newIds = new Set<string>();
  for (const entry of migration.entries) {
    if (
      !entry ||
      typeof entry.oldId !== "string" ||
      typeof entry.newId !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{0,127}$/.test(entry.oldId) ||
      !/^[a-z0-9][a-z0-9_-]{0,127}$/.test(entry.newId) ||
      entry.oldId === entry.newId ||
      oldIds.has(entry.oldId) ||
      newIds.has(entry.newId) ||
      (entry.oldMarkdownPath !== undefined &&
        typeof entry.oldMarkdownPath !== "string") ||
      (entry.newMarkdownPath !== undefined &&
        typeof entry.newMarkdownPath !== "string")
    )
      throw new Error(`题号迁移条目重复或无效：${entry?.oldId}`);
    oldIds.add(entry.oldId);
    newIds.add(entry.newId);
  }
  if ([...oldIds].some((id) => newIds.has(id)))
    throw new Error("题号迁移不能包含循环或连续重命名");
  return migration!;
}

/** Private compatibility data never creates a second question row or public ID. */
export function appliedQuestionIdEntries(db: DatabaseSync): AppliedEntry[] {
  const raw = (
    db
      .prepare("SELECT value FROM settings WHERE key LIKE ? ORDER BY key")
      .all(`${journalPrefix}%`) as Row[]
  ).flatMap((row) => {
    const journal = JSON.parse(row.value) as MigrationJournal;
    if (!Array.isArray(journal.entries)) throw new Error("题号迁移记录损坏");
    return journal.entries;
  });
  const byOldId = new Map(raw.map((entry) => [entry.oldId, entry]));
  // A PWA opened before either migration must resolve all the way to the one
  // current identity, including its original revision hash and Markdown path.
  return raw.map((original) => {
    let current = original;
    let revisions = { ...original.revisions };
    const seen = new Set([original.oldId]);
    while (byOldId.has(current.newId)) {
      if (seen.has(current.newId)) throw new Error("题号迁移记录包含循环");
      seen.add(current.newId);
      const next = byOldId.get(current.newId)!;
      revisions = Object.fromEntries(
        Object.entries(revisions).map(([oldRevision, revision]) => [
          oldRevision,
          next.revisions[revision] ?? revision,
        ]),
      );
      current = next;
    }
    return {
      ...original,
      newId: current.newId,
      newMarkdownPath: current.newMarkdownPath ?? original.newMarkdownPath,
      revisions,
    };
  });
}

export function rekeyQuestion(
  question: Question,
  entry: QuestionIdMigrationEntry,
): Question {
  const path = question.markdownPath;
  return {
    ...normalizeQuestionBanks(question),
    id: entry.newId,
    markdownPath:
      path === entry.oldMarkdownPath && entry.newMarkdownPath
        ? entry.newMarkdownPath
        : typeof path === "string"
          ? path.replaceAll(entry.oldId, entry.newId)
          : path,
  };
}

/** Both editions may already have favorites, notes, attempts, or a place in the same round. */
function reconcileDuplicateLearning(
  db: DatabaseSync,
  { oldId, newId }: QuestionIdMigrationEntry,
) {
  const mergeNotes = (notes: (string | null)[]) =>
    [...new Set(notes.filter((note) => !!note))].join("\n\n");
  const states = db
    .prepare(
      "SELECT * FROM question_state WHERE question_id IN (?,?) ORDER BY question_id",
    )
    .all(newId, oldId) as Row[];
  if (states.length === 2) {
    // Attempts were rekeyed above; their id is the original submission order.
    const attempts = db
      .prepare(
        "SELECT selected,correct,created_at FROM attempts WHERE question_id=? ORDER BY id",
      )
      .all(newId) as Row[];
    const first = attempts[0],
      last = attempts.at(-1);
    const lastGraded = attempts.filter((a) => a.correct !== null).at(-1);
    const everWrong = attempts.some((a) => a.correct === 0);
    db.prepare(
      `UPDATE question_state SET favorite=?,note=?,attempts=?,first_answer=?,
      first_correct=?,last_correct=?,last_attempt_at=?,wrong=?,corrected=? WHERE question_id=?`,
    ).run(
      Number(states.some((s) => s.favorite)),
      mergeNotes(states.map((s) => s.note)),
      attempts.length,
      first?.selected ?? null,
      first?.correct ?? null,
      last?.correct ?? null,
      last?.created_at ?? null,
      Number(everWrong && lastGraded?.correct === 0),
      Number(everWrong && lastGraded?.correct === 1),
      newId,
    );
    db.prepare("DELETE FROM question_state WHERE question_id=?").run(oldId);
  }
  const overlaps = db
    .prepare(
      `SELECT r.id, r.current_position FROM practice_rounds r
    JOIN practice_round_items a ON a.round_id=r.id AND a.question_id=?
    JOIN practice_round_items b ON b.round_id=r.id AND b.question_id=?`,
    )
    .all(oldId, newId);
  for (const round of overlaps) {
    // Keep submitted feedback ahead of a blank duplicate. All original attempts remain in history.
    const [keep, drop] = db
      .prepare(
        `SELECT * FROM practice_round_items WHERE round_id=?
      AND question_id IN (?,?) ORDER BY (attempt_id IS NOT NULL) DESC,
      (reviewed_at IS NOT NULL) DESC, (selected!='[]') DESC, (position=?) DESC,
      elapsed_ms DESC, position`,
      )
      .all(round.id, oldId, newId, round.current_position) as Row[];
    db.prepare(
      "DELETE FROM practice_round_items WHERE round_id=? AND position=?",
    ).run(round.id, drop.position);
    db.prepare(
      "UPDATE practice_round_items SET note=?, reviewed_at=COALESCE(reviewed_at,?) WHERE round_id=? AND position=?",
    ).run(
      mergeNotes([keep.note, drop.note]) || keep.note,
      drop.reviewed_at,
      round.id,
      keep.position,
    );
    db.prepare(
      `UPDATE practice_rounds SET version=version+1,
      current_position=CASE WHEN current_position=? THEN ? ELSE current_position END WHERE id=?`,
    ).run(drop.position, keep.position, round.id);
  }
}

/**
 * Change the actual SQLite identity and every revision reference together.
 * The old identity survives only in the private migration journal for requests
 * from an already-open PWA. Learning values and answer snapshots are unchanged.
 */
export function migrateQuestionIds(
  db: DatabaseSync,
  input: QuestionIdMigration,
): { migrated: number; revisions: number; alreadyApplied: boolean } {
  const migration = validateQuestionIdMigration(input);
  const journalKey = `${journalPrefix}${migration.version}`;
  const completed = db
    .prepare("SELECT value FROM settings WHERE key=?")
    .get(journalKey) as Row | undefined;
  if (completed) {
    const journal = JSON.parse(completed.value) as MigrationJournal;
    const entries = new Map(
      journal.entries.map((entry) => [entry.oldId, entry.newId]),
    );
    if (
      migration.entries.some(
        (entry) =>
          entries.has(entry.oldId) && entries.get(entry.oldId) !== entry.newId,
      )
    )
      throw new Error("已执行的题号迁移与源清单不一致");
    if (
      migration.entries.some((entry) =>
        db.prepare("SELECT id FROM questions WHERE id=?").get(entry.oldId),
      )
    )
      throw new Error("已迁移的旧题号被重新导入，请检查部署版本");
    return { migrated: 0, revisions: 0, alreadyApplied: true };
  }
  return transaction(db, () => {
    // Existing foreign keys do not cascade. Defer their checks until all keys
    // have changed, then validate before the transaction can commit.
    db.exec("PRAGMA defer_foreign_keys=ON");
    const applied: AppliedEntry[] = [];
    let revisionCount = 0;
    for (const entry of migration.entries) {
      const current = db
        .prepare("SELECT * FROM questions WHERE id=?")
        .get(entry.oldId) as Row | undefined;
      if (!current) continue;
      const targetExists = !!db
        .prepare("SELECT id FROM questions WHERE id=?")
        .get(entry.newId);
      if (targetExists && !migration.mergeExisting)
        throw new Error(`目标题号已存在，无法安全合并学习记录：${entry.newId}`);
      const snapshots = db
        .prepare("SELECT * FROM question_revisions WHERE question_id=?")
        .all(entry.oldId) as Row[];
      if (!snapshots.some((row) => row.revision === current.revision))
        throw new Error(`当前题目缺少修订快照：${entry.oldId}`);
      const revisions: Record<string, string> = {};
      const converted = snapshots.map((row) => {
        const question = JSON.parse(row.body) as Question;
        if (question.id !== entry.oldId)
          throw new Error(`修订快照题号不一致：${entry.oldId}`);
        const body = JSON.stringify(rekeyQuestion(question, entry));
        const revision = hash(body);
        revisions[row.revision] = revision;
        return {
          body,
          revision,
          oldRevision: row.revision,
          importedAt: row.imported_at,
        };
      });
      if (
        new Set(converted.map((row) => row.revision)).size !== converted.length
      )
        throw new Error(`题号迁移产生重复修订：${entry.oldId}`);
      const unknownAttempt = db
        .prepare("SELECT question_revision FROM attempts WHERE question_id=?")
        .all(entry.oldId)
        .find((row) => !revisions[row.question_revision as string]);
      if (unknownAttempt)
        throw new Error(`学习记录引用不存在的修订：${entry.oldId}`);
      const currentQuestion = JSON.parse(current.body) as Question;
      if (currentQuestion.id !== entry.oldId)
        throw new Error(`题目正文题号不一致：${entry.oldId}`);
      const currentBody = JSON.stringify(rekeyQuestion(currentQuestion, entry));
      const currentRevision = hash(currentBody);
      if (revisions[current.revision] !== currentRevision)
        throw new Error(`当前题目与修订快照不一致：${entry.oldId}`);
      if (targetExists) {
        db.prepare("DELETE FROM questions WHERE id=?").run(entry.oldId);
      } else {
        db.prepare(
          "UPDATE questions SET id=?,body=?,revision=? WHERE id=?",
        ).run(entry.newId, currentBody, currentRevision, entry.oldId);
      }
      db.prepare("DELETE FROM question_revisions WHERE question_id=?").run(
        entry.oldId,
      );
      const saveSnapshot = db.prepare(
        "INSERT INTO question_revisions(question_id,revision,body,imported_at) VALUES(?,?,?,?) ON CONFLICT(question_id,revision) DO NOTHING",
      );
      for (const row of converted) {
        saveSnapshot.run(entry.newId, row.revision, row.body, row.importedAt);
        db.prepare(
          "UPDATE attempts SET question_revision=? WHERE question_id=? AND question_revision=?",
        ).run(row.revision, entry.oldId, row.oldRevision);
      }
      db.prepare("UPDATE attempts SET question_id=? WHERE question_id=?").run(
        entry.newId,
        entry.oldId,
      );
      if (targetExists) reconcileDuplicateLearning(db, entry);
      db.prepare(
        "UPDATE question_state SET question_id=? WHERE question_id=?",
      ).run(entry.newId, entry.oldId);
      for (const [oldRevision, newRevision] of Object.entries(revisions))
        db.prepare(
          "UPDATE practice_round_items SET question_revision=? WHERE question_id=? AND question_revision=?",
        ).run(newRevision, entry.oldId, oldRevision);
      db.prepare(
        "UPDATE practice_round_items SET question_id=? WHERE question_id=?",
      ).run(entry.newId, entry.oldId);
      db.prepare(
        "UPDATE external_error_links SET question_id=? WHERE question_id=?",
      ).run(entry.newId, entry.oldId);
      db.prepare(
        "UPDATE simulation_question_map SET question_id=? WHERE question_id=?",
      ).run(entry.newId, entry.oldId);
      applied.push({ ...entry, revisions });
      revisionCount += converted.length;
    }
    const rewrite = questionIdReferenceRewriter(migration.entries);
    // External mock exams can link both active and deleted records to question
    // IDs. Keep their scores, dates, versions and all other user values intact.
    for (const row of db
      .prepare("SELECT id,body FROM mock_exams")
      .all() as Row[]) {
      const body = rewrite(row.body);
      if (body !== row.body)
        db.prepare("UPDATE mock_exams SET body=? WHERE id=?").run(body, row.id);
    }
    for (const row of db
      .prepare("SELECT question_id,note FROM question_state WHERE note != ''")
      .all() as Row[]) {
      const note = rewrite(row.note);
      if (note !== row.note)
        db.prepare("UPDATE question_state SET note=? WHERE question_id=?").run(
          note,
          row.question_id,
        );
    }
    for (const row of db
      .prepare(
        "SELECT id,parameters,start_parameters,title,scope_labels FROM practice_rounds",
      )
      .all() as Row[]) {
      const parameters = rewrite(row.parameters),
        startParameters = rewrite(row.start_parameters),
        title = rewrite(row.title),
        scopeLabels = rewrite(row.scope_labels);
      if (
        parameters !== row.parameters ||
        startParameters !== row.start_parameters ||
        title !== row.title ||
        scopeLabels !== row.scope_labels
      )
        db.prepare(
          "UPDATE practice_rounds SET parameters=?,start_parameters=?,title=?,scope_labels=? WHERE id=?",
        ).run(parameters, startParameters, title, scopeLabels, row.id);
    }
    for (const row of db
      .prepare(
        "SELECT round_id,position,note FROM practice_round_items WHERE note IS NOT NULL",
      )
      .all() as Row[]) {
      const note = rewrite(row.note);
      if (note !== row.note)
        db.prepare(
          "UPDATE practice_round_items SET note=? WHERE round_id=? AND position=?",
        ).run(note, row.round_id, row.position);
    }
    for (const row of db
      .prepare("SELECT id,output,error FROM codex_jobs")
      .all() as Row[]) {
      const output = rewrite(row.output);
      const error = row.error == null ? null : rewrite(row.error);
      if (output !== row.output || error !== row.error)
        db.prepare("UPDATE codex_jobs SET output=?,error=? WHERE id=?").run(
          output,
          error,
          row.id,
        );
    }
    if (!migration.entries.length)
      return { migrated: 0, revisions: 0, alreadyApplied: false };
    const byOldId = new Map(applied.map((entry) => [entry.oldId, entry]));
    // Persisted recommendation choices must remain valid, avoiding a fresh
    // Codex request just because their question was renumbered.
    for (const row of db
      .prepare(
        "SELECT key,value FROM settings WHERE key LIKE '_recommendationSelection:%'",
      )
      .all() as Row[]) {
      try {
        const saved = JSON.parse(row.value);
        const selected = saved.result?.recommendation?.question;
        const entry = selected && byOldId.get(selected.id);
        if (!entry) continue;
        selected.id = entry.newId;
        if (selected.revision && entry.revisions[selected.revision])
          selected.revision = entry.revisions[selected.revision];
        if (saved.result.currentState?.questionId === entry.oldId)
          saved.result.currentState.questionId = entry.newId;
        db.prepare("UPDATE settings SET value=? WHERE key=?").run(
          rewrite(JSON.stringify(saved)),
          row.key,
        );
      } catch {
        // A malformed private cache was already unusable; it is not learning data.
        db.prepare("DELETE FROM settings WHERE key=?").run(row.key);
      }
    }
    // Retain other private/public settings while canonicalizing any stored
    // question links. Historical journals are immutable chain evidence.
    for (const row of db
      .prepare("SELECT key,value FROM settings WHERE key NOT LIKE ?")
      .all(`${journalPrefix}%`) as Row[]) {
      const value = rewrite(row.value);
      if (value !== row.value)
        db.prepare("UPDATE settings SET value=? WHERE key=?").run(
          value,
          row.key,
        );
    }
    // Register the whole canonical namespace on fresh installations too. An
    // old release must not reintroduce legacy IDs after new learning is saved.
    const journal: MigrationJournal = {
      version: migration.version,
      appliedAt: new Date().toISOString(),
      entries: migration.entries.map(
        (entry) => byOldId.get(entry.oldId) ?? { ...entry, revisions: {} },
      ),
    };
    db.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run(
      journalKey,
      JSON.stringify(journal),
    );
    // A pre-migration release must not silently import legacy IDs back into
    // this database. New releases support version 3 without replacing data.
    db.prepare("UPDATE schema_version SET version=MAX(version,?)").run(
      migration.schemaVersion ?? 3,
    );
    if (db.prepare("PRAGMA foreign_key_check").all().length)
      throw new Error("题号迁移后外键检查失败");
    return {
      migrated: applied.length,
      revisions: revisionCount,
      alreadyApplied: false,
    };
  });
}
