import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** Connection-local observers; no schema migration or writes to learning data. */
export class ReadVersions {
  private readonly epoch = randomUUID();
  private ready = false;
  constructor(private readonly db: DatabaseSync) {}

  read(): { content: string; learning: string; recitation: string } {
    if (!this.ready) {
      this.db.exec(`
        CREATE TEMP TABLE IF NOT EXISTS repository_read_generation (
          content INTEGER NOT NULL, learning INTEGER NOT NULL, recitation INTEGER NOT NULL
        );
        INSERT INTO repository_read_generation(content, learning, recitation)
          SELECT 0,0,0 WHERE NOT EXISTS (SELECT 1 FROM repository_read_generation);
        ${[
          "questions",
          "question_state",
          "attempts",
          "mock_exams",
          "external_error_links",
          "simulation_wrong_items",
          "simulation_question_map",
        ]
          .flatMap((table) =>
            ["INSERT", "UPDATE", "DELETE"].map(
              (
                operation,
              ) => `CREATE TEMP TRIGGER IF NOT EXISTS repository_read_${table}_${operation.toLowerCase()}
                AFTER ${operation} ON main.${table} BEGIN
                  UPDATE repository_read_generation SET ${table === "questions" ? "content=content+1" : "learning=learning+1"};
                END;`,
            ),
          )
          .join("\n")}
        ${["INSERT", "UPDATE", "DELETE"].map((operation) => {
          const row = operation === "DELETE" ? "OLD" : "NEW";
          return `CREATE TEMP TRIGGER IF NOT EXISTS read_recitation_settings_${operation}
            AFTER ${operation} ON main.settings
            WHEN ${row}.key GLOB '_recitationFirstView:*' OR ${row}.key IN ('recitationPreferences', 'recommendationPreferences') BEGIN
              UPDATE repository_read_generation SET recitation=recitation+1;
            END;`;
        }).join("\n")}
        CREATE TEMP TRIGGER IF NOT EXISTS read_recitation_checkpoint
          AFTER UPDATE OF reviewed_at ON main.practice_round_items
          WHEN NEW.reviewed_at IS NOT OLD.reviewed_at BEGIN
            UPDATE repository_read_generation SET recitation=recitation+1;
          END;
        CREATE TEMP TRIGGER IF NOT EXISTS read_recitation_legacy_delete
          AFTER DELETE ON main.practice_round_items WHEN OLD.reviewed_at IS NOT NULL BEGIN
            UPDATE repository_read_generation SET recitation=recitation+1;
          END;
        CREATE TEMP TRIGGER IF NOT EXISTS read_submitted_simulation_insert
          AFTER INSERT ON main.simulation_sessions
          WHEN json_extract(NEW.body, '$.status')='submitted' BEGIN
            UPDATE repository_read_generation SET learning=learning+1;
          END;
        CREATE TEMP TRIGGER IF NOT EXISTS read_submitted_simulation_update
          AFTER UPDATE OF body ON main.simulation_sessions
          WHEN json_extract(NEW.body, '$.status')='submitted'
            OR json_extract(OLD.body, '$.status')='submitted' BEGIN
            UPDATE repository_read_generation SET learning=learning+1;
          END;
        CREATE TEMP TRIGGER IF NOT EXISTS read_submitted_simulation_delete
          AFTER DELETE ON main.simulation_sessions
          WHEN json_extract(OLD.body, '$.status')='submitted' BEGIN
            UPDATE repository_read_generation SET learning=learning+1;
          END;
      `);
      // Recommendation pins/exposure and preferences live in settings. Their
      // writes must not expire question lists; preferences have their own cache.
      // TEMP creation also rolls back. Re-establish observers after a transaction
      // that performed the first read, instead of retaining a false ready flag.
      this.ready = !this.db.isTransaction;
    }
    const external = this.db.prepare("PRAGMA data_version").get()!.data_version;
    const local = this.db
      .prepare("SELECT content,learning,recitation FROM repository_read_generation")
      .get()!;
    // SQLite exposes only a database-wide version for other connections. Their
    // commits conservatively invalidate both kinds of reads, without a bank scan.
    const content = `${this.epoch}:${external}:${local.content}`;
    return { content, learning: `${content}:${local.learning}`, recitation: `${content}:${local.recitation}` };
  }
}
