import assert from "node:assert/strict";
import { test } from "node:test";
import {
  linkedQuestionId,
  questionMarkdownLink,
  questionUrl,
} from "../shared/question-link.ts";

test("native and Obsidian links survive a changed port, web links retain their site", (t) => {
  const id = "q-000001";
  const link = "sgcc-practice://question/" + id;
  t.after(() => Reflect.deleteProperty(globalThis, "location"));
  for (const origin of [
    "http://127.0.0.1:4319",
    "http://127.0.0.1:50329",
    "https://study.example",
  ]) {
    Object.defineProperty(globalThis, "location", {
      value: { origin },
      configurable: true,
    });
    assert.equal(questionUrl(id, true), link);
    assert.equal(questionMarkdownLink(id, true), `[${id}](${link})`);
    const web = origin + "/#/practice?id=" + id;
    assert.equal(questionUrl(id), web);
    assert.equal(questionMarkdownLink(id, false), `[${id}](${web})`);
  }
  assert.equal(linkedQuestionId(link), id);
  assert.equal(linkedQuestionId(questionUrl("q-1000000", true)), "q-1000000");
});

test("only question identifiers can be passed to the local app", () => {
  const id = "q-000001";
  const base = "sgcc-practice://question/";
  for (const raw of [
    "",
    "q-1",
    "q-" + "1".repeat(33),
    "../" + id,
    "%71-000001",
    id + "/..",
    id + "?a=1",
    id + "#/settings",
    id + "\n",
    id + "/extra",
    id + "%00",
    id + "'",
  ]) {
    assert.equal(linkedQuestionId(base + raw), undefined);
    assert.throws(() => questionUrl(raw, true));
  }
  for (const other of [
    "https://question/",
    "sgcc-practice://other/",
    "sgcc-practice://user@question/",
    "sgcc-practice://question:4319/",
    "x" + base,
  ])
    assert.equal(linkedQuestionId(other + id), undefined);
});
