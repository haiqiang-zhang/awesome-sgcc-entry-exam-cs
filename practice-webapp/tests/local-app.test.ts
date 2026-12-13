import { strict as assert } from "node:assert";
import { once } from "node:events";
import {
  mkdtempSync,
  writeFileSync,
  readdirSync,
  rmSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../server/app.ts";
import { loadReferencedPapers } from "../server/referenced-papers.ts";
import { parseQuestion, renderQuestion } from "../shared/question-markdown.ts";

const path = "questions/co/q-000001.md";
const fixture = `---
{
  "id":"q-000001","banks":["hengzhen"],"type":"single","subject":"co","number":1,
  "sources":[{"file":"示例","pages":[],"simulationPaperId":"demo","absoluteQuestionNumber":"1","exam":{"number":1,"title":"示例试卷","points":0.5}}]
}
---

# q-000001

## 题目

选择正确答案。

![题图](assets/diagram.png)

## 选项

- A. 甲
- B. 乙

## 答案

A

## 解析

示例解析。
`;

test("Markdown retains paper metadata and figures across edits and simulations", () => {
  const q = parseQuestion(fixture, path);
  const [paper] = loadReferencedPapers([
    parseQuestion(renderQuestion(q), path),
  ]);
  assert.equal(paper.title, "示例试卷");
  assert.equal(paper.questions[0].points, 0.5);
  assert.match(
    paper.questions[0].stem,
    /\/content\/questions\/co\/assets\/diagram.png/,
  );
  assert.deepEqual(paper.questions[0].answer, ["A"]);
});

test("clean start, same-origin writes, restart and no background backup files", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "practice-app-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "content/questions/co/assets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(root, "content", path), fixture);
  writeFileSync(join(folder, "diagram.png"), Buffer.from([137, 80, 78, 71]));
  for (const attempts of [0, 1]) {
    const service = createApp({ root });
    const server = service.app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const api = `http://127.0.0.1:${address.port}/api`;
      const id = api + "/questions/q-000001";
      assert.equal((await (await fetch(api + "/health")).json()).questions, 1);
      assert.equal((await fetch(api + "/auth/session")).status, 404);
      assert.equal(
        (await fetch(api + "/simulations/sessions").then((r) => r.json()))
          .length,
        0,
      );
      assert.equal(
        (await fetch(id).then((r) => r.json())).state.attempts,
        attempts,
      );
      assert.equal(
        service.db.prepare("SELECT COUNT(*) n FROM question_revisions").get()
          ?.n,
        1,
      );
      if (!attempts) {
        const body = JSON.stringify({
          selected: ["A"],
          mode: "practice",
          durationMs: 1000,
          requestId: "example-1",
        });
        const post = {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json" },
        };
        const denied = await fetch(id + "/attempts", {
          ...post,
          headers: { ...post.headers, origin: "https://example.org" },
        });
        assert.equal(denied.status, 403);
        const res = await fetch(id + "/attempts", post);
        assert.ok(res.ok, await res.text());
      }
    } finally {
      server.close();
      service.close();
    }
    assert.deepEqual(readdirSync(join(root, "data")), ["study.sqlite"]);
  }
});

test("desktop bank overlays edits and keeps bundled images and new questions", (t) => {
  const root = mkdtempSync(join(tmpdir(), "practice-desktop-overlay-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bundled = join(root, "content");
  const overlay = join(root, "overlay");
  mkdirSync(join(bundled, "questions/co/assets"), { recursive: true });
  mkdirSync(join(overlay, "questions/co"), { recursive: true });
  writeFileSync(join(bundled, path), fixture);
  writeFileSync(
    join(bundled, "questions/co/assets/diagram.png"),
    Buffer.from([137, 80, 78, 71]),
  );
  const other = path.replace("000001", "000002");
  writeFileSync(
    join(bundled, other),
    fixture.replaceAll("000001", "000002").replaceAll('"demo"', '"demo-2"'),
  );
  writeFileSync(
    join(overlay, path),
    fixture.replace("示例解析。", "本机编辑。"),
  );
  const service = createApp({
    root,
    editableContentDir: overlay,
    overlayContent: true,
  });
  try {
    assert.equal(service.repo.activeQuestionCount(), 2);
    assert.match(
      service.questionEditor.readMarkdown("q-000001").markdown,
      /本机编辑/,
    );
    assert.match(
      service.questionEditor.readMarkdown("q-000002").markdown,
      /示例解析/,
    );
  } finally {
    service.close();
  }
});
