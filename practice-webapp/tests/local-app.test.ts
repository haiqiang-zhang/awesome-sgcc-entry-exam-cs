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
import { openDatabase } from "../server/db.ts";
import { MockExamStore } from "../server/mock-exams.ts";
import { PracticeRoundService } from "../server/practice-round-service.ts";
import { correctionRoundSource } from "../server/practice-round-sources.ts";
import { Repository } from "../server/repository.ts";
import { SimulationStore } from "../server/simulation.ts";
import { paperTitle } from "../shared/paper-titles.ts";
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
      assert.equal((await fetch(api + "/app-update")).status, 404);
      assert.equal(
        (await fetch(api + "/app-update", { method: "POST" })).status,
        404,
      );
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

test("paper names include one cohort after the publisher and preserve dates and numbers", () => {
  for (const [id, original, expected] of [
    ["vivi-sprint-12", "vivi冲刺模拟卷12", "VV 27届 冲刺模拟卷12"],
    [
      "vivi-computer-final-20261130",
      "vivi 计算机类结课测试（11.30）",
      "VV 27届 计算机类结课测试（11.30）",
    ],
    [
      "archive-gwzpks-20260927",
      "27届国网【计算机类】全科模考1",
      "YC 27届 国网【计算机类】全科模考1",
    ],
    ["archive-yicheng-20261201", "考前密卷", "YC 27届 考前密卷"],
    [
      "archive-hengzhen-20261030",
      "27届10月模考大赛-计算机类",
      "HZ 27届 10月模考大赛-计算机类",
    ],
    [
      "hengzhen-2027-cs",
      "衡真27届一批计算机类模考卷五",
      "HZ 27届 一批计算机类模考卷五",
    ],
    ["tianxing-2027-1", "天行全真模拟卷1", "TX 27届 全真模拟卷1"],
    ["archive-luoyan-20261112", "珞研27模拟卷2", "LY 27届 模拟卷2"],
    [
      "archive-erpangtihai-20261011",
      "与伴考前60天摸底考-国网计算机",
      "YB 27届 考前60天摸底考-国网计算机",
    ],
    [
      "archive-luoyan-20261105",
      "27新考纲摸底模考-计算机",
      "LY 27届 新考纲摸底模考-计算机",
    ],
    [
      "archive-luoyan-20261002",
      "国网计算机冲刺模拟卷1（2026新考纲）",
      "LY 26届 国网计算机冲刺模拟卷1（2026新考纲）",
    ],
    [
      "archive-luoyan-20261002",
      "LY 27届 国网计算机冲刺模拟卷1（2026新考纲）",
      "LY 26届 国网计算机冲刺模拟卷1（2026新考纲）",
    ],
    ["archive-luoyan-20261122", "LY 27模拟卷8", "LY 27届 模拟卷8"],
    [
      "archive-yicheng-20261201",
      "YC 27届国网1批【计算机类】考前密卷",
      "YC 27届 国网1批【计算机类】考前密卷",
    ],
    ["demo", "我的测试卷", "我的测试卷"],
  ]) {
    assert.equal(paperTitle(id, original), expected);
    assert.equal(paperTitle(id, expected), expected);
  }
});

test("old scores and wrong answers follow the paper ID without changing the snapshot", (t) => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const repo = new Repository(db);
  const id = "vivi-sprint-1";
  const original = "vivi冲刺模拟卷1";
  const q = parseQuestion(
    fixture.replace("demo", id).replace("示例试卷", original),
    path,
  );
  repo.importQuestions([q]);
  const [paper] = loadReferencedPapers(repo.all());
  const old = new SimulationStore(db, [{ ...paper, title: original }]);
  const run = old.start("existing-run", id, 120);
  const answered = old.checkpoint(run.id, {
    version: run.version,
    question: 1,
    selected: ["B"],
  });
  const { result } = old.submit(run.id, answered.version);
  assert.equal(result?.wrong, 1);
  const snapshot = () =>
    db.prepare("SELECT body FROM simulation_sessions WHERE id=?").get(run.id)
      ?.body;
  const before = snapshot();

  const rounds = new PracticeRoundService(repo, [correctionRoundSource]);
  const correction = rounds.start({
    requestId: "review-round",
    source: "correction",
    parameters: { reviewSource: "mock", exam: run.id },
  });
  assert.equal(correction.scopeLabels[1], original);
  const current = new SimulationStore(db, [paper]);
  repo.simulationTitle = (id) => current.paperTitle(id);
  const analytics = new MockExamStore(repo, current);
  function check(title: string) {
    assert.equal(current.catalog()[0].title, title);
    assert.equal(rounds.get(correction.id).scopeLabels[1], title);
    assert.equal(rounds.history().items[0].scopeLabels[1], title);
    assert.equal(current.get(run.id).paper.title, title);
    assert.equal(current.list()[0].title, title);
    assert.equal(analytics.summaries()[0].title, title);
    assert.equal(
      repo.stateMap().get(q.id)?.simulationSources?.[0].title,
      title,
    );
    assert.equal(repo.detail(q.id).simulationTitles?.[id], title);
    assert.deepEqual(current.get(run.id).result, result);
    assert.equal(snapshot(), before);
  }
  check("VV 27届 冲刺模拟卷1");
  current.renamePaper(id, "VV 冲刺模拟卷1");
  check("VV 27届 冲刺模拟卷1");
  current.renamePaper(id, "个人复习卷");
  check("个人复习卷");
});
