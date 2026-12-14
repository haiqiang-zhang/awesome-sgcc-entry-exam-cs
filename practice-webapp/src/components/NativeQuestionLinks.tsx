import { useLayoutEffect, useState } from "react";
import { navigate } from "../api";
import { Dialog, DialogActions, DialogContent, DialogTitle } from "./controls";
import { Button } from "./ui/button";

declare global {
  interface Window {
    openSgccQuestion?: (id: string) => boolean;
  }
}

type Pending = { id: string; exam: boolean };
let ask: ((target?: Pending) => void) | undefined;

function openQuestion(id: string) {
  ask?.();
  window.dispatchEvent(new Event("sgcc:open-question"));
  navigate("practice", { id });
}

// The shell may deliver a second link as soon as the document loads, before
// React mounts. The hash also survives the optional first-run setup.
if (import.meta.env.MODE === "native") {
  window.openSgccQuestion = (id) => {
    if (typeof id !== "string" || !/^q-[0-9]{6,32}$/.test(id)) return false;
    const current =
      document.querySelector<HTMLElement>(
        ".recommendation-practice [data-question-id]",
      ) ??
      document.querySelector<HTMLElement>(
        ".practice-layout [data-question-id]",
      );
    if (current?.dataset.questionId === id) return true;
    const exam = !!document.querySelector("[data-active-exam]");
    if (ask && (exam || document.querySelector("[data-pending-edit]"))) {
      ask({ id, exam });
    } else {
      openQuestion(id);
    }
    return true;
  };
}

export function NativeQuestionLinks() {
  const [pending, setPending] = useState<Pending>();
  useLayoutEffect(() => {
    ask = setPending;
    return () => {
      ask = undefined;
    };
  }, []);
  if (!pending) return null;
  const cancel = () => setPending(undefined);
  return (
    <Dialog open onClose={cancel} maxWidth="xs" fullWidth>
      <DialogTitle>打开题目 {pending.id}？</DialogTitle>
      <DialogContent>
        {pending.exam
          ? "离开模考后计时会继续。你可以先暂停考试，再打开链接。"
          : "离开当前页可能会丢失未保存的内容。"}
      </DialogContent>
      <DialogActions>
        <Button variant="outline" onClick={cancel}>
          留在当前页
        </Button>
        <Button onClick={() => openQuestion(pending.id)}>打开题目</Button>
      </DialogActions>
    </Dialog>
  );
}
