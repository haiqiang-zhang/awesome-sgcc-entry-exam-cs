import { useEffect, useState } from "react";
import { Check, LoaderCircle, RefreshCw } from "lucide-react";
import type { ChatGPTCatalog, ChatGPTSelection } from "../../shared/types";
import { api } from "../api";
import { Button } from "./ui/button";

const selectStyle =
  "h-10 w-full min-w-0 rounded-lg border bg-background px-3 font-normal disabled:opacity-60";

export function ChatGPTModelPicker({
  account,
  disabled,
  onSavingChange,
}: {
  account?: string;
  disabled: boolean;
  onSavingChange: (saving: boolean) => void;
}) {
  const [catalog, setCatalog] = useState<ChatGPTCatalog>();
  const [revision, refresh] = useState(0);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<"idle" | "saving" | "saved">("idle");

  useEffect(() => {
    const controller = new AbortController();
    setCatalog(undefined);
    setError("");
    setProgress("idle");
    api
      .chatGPTModels(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (account && data.account !== account)
          throw new Error("ChatGPT 账号已切换，请重新打开设置。");
        if (!data.models.length)
          throw new Error("当前账号没有可用模型，请检查 ChatGPT 授权。");
        setCatalog(data);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason.message);
      });
    return () => controller.abort();
  }, [account, revision]);

  async function save(selection: ChatGPTSelection) {
    if (!catalog || disabled || progress === "saving") return;
    onSavingChange(true);
    setProgress("saving");
    setError("");
    setCatalog({ ...catalog, selection });
    try {
      const next = await api.saveChatGPTModel(catalog.account, selection);
      if (next.account !== catalog.account)
        throw new Error("ChatGPT 账号已切换，请重新打开设置。");
      setCatalog(next);
      setProgress("saved");
    } catch (reason) {
      setCatalog(catalog);
      setProgress("idle");
      setError((reason as Error).message);
    } finally {
      onSavingChange(false);
    }
  }

  const selection = catalog?.selection;
  const model = selection?.model
    ? catalog?.models.find((m) => m.slug === selection.model)
    : catalog?.models[0];
  const staleEffort =
    model && selection?.effort && !model.efforts.includes(selection.effort);
  const loading = !catalog && !error;
  const saving = progress === "saving";
  return (
    <div className="w-full min-w-0 max-w-xl space-y-2 text-sm">
      {catalog && selection && (
        <div className="flex flex-wrap gap-3">
          <label className="grid min-w-0 flex-[1_1_12rem] gap-1.5 font-medium">
            模型
            <select
              className={selectStyle}
              aria-label="ChatGPT 模型"
              value={selection.model ?? ""}
              disabled={disabled || saving}
              onChange={(e) =>
                void save({ model: e.target.value || null, effort: null })
              }
            >
              <option value="">自动（{catalog.models[0].displayName}）</option>
              {!model && (
                <option value={selection.model ?? ""} disabled>
                  原模型已不可用
                </option>
              )}
              {catalog.models.map((m) => (
                <option key={m.slug} value={m.slug}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 flex-[1_1_11rem] gap-1.5 font-medium">
            推理强度（Effort）
            <select
              className={selectStyle}
              aria-label="推理强度（Effort）"
              value={model ? (selection.effort ?? "") : ""}
              disabled={
                disabled ||
                saving ||
                !model ||
                (!model.efforts.length && !staleEffort)
              }
              onChange={(e) => {
                // A specific effort belongs to the selected model, even in auto mode.
                if (model)
                  void save({
                    model: model.slug,
                    effort: e.target.value || null,
                  });
              }}
            >
              <option value="">
                {!model
                  ? "请先选择模型"
                  : !model.efforts.length
                    ? "使用模型默认值"
                    : model.defaultEffort
                      ? `默认（${model.defaultEffort}）`
                      : "默认"}
              </option>
              {staleEffort && (
                <option value={selection.effort ?? ""} disabled>
                  原强度已不可用
                </option>
              )}
              {model?.efforts.map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1 text-muted-foreground">
        <span role="status" className="flex items-center gap-1.5 text-xs">
          {(loading || saving) && (
            <LoaderCircle size={14} className="animate-spin" />
          )}
          {progress === "saved" && (
            <Check size={14} className="text-emerald-700" />
          )}
          {loading
            ? "正在读取 ChatGPT 模型…"
            : saving
              ? "正在保存…"
              : progress === "saved"
                ? "已为当前账号保存"
                : catalog && "选择后自动保存"}
        </span>
        {!loading && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || saving}
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw /> 刷新模型列表
          </Button>
        )}
      </div>
      {error ? (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      ) : catalog && (!model || staleEffort) ? (
        <p className="text-destructive" role="alert">
          {model ? "请重新选择推理强度。" : "请重新选择模型。"}
        </p>
      ) : null}
    </div>
  );
}
