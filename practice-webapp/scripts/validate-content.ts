import { loadMarkdownQuestions, validateQuestions } from "./content-lib.ts";
import { loadReferencedPapers } from "../server/referenced-papers.ts";

const questions = loadMarkdownQuestions();
const { errors, warnings } = validateQuestions(questions);
if (!questions.length) errors.push("题库为空");
if (errors.length) throw new Error(errors.slice(0, 20).join("\n"));
const papers = loadReferencedPapers(questions);
console.log(
  `校验通过，共 ${questions.length} 道题，${papers.length} 套模拟卷，${warnings.length} 条内容提示。`,
);
