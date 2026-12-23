import { useEffect, useId, useMemo, useState } from "react";
import {
  BookMarked,
  ChartNoAxesColumn,
  ListFilter,
  Save,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { Alert } from "@/components/controls";
import { Button } from "@/components/ui/button";
import type { Catalog } from "../../shared/types";
import {
  targetKey,
  type RecommendationPreferences,
  type RecommendationTarget,
} from "../../shared/recommendations";
import { api, useResource } from "../api";
import { ErrorState, Loading, Panel } from "./Common";
import { RecommendationScopeDialog } from "./RecommendationScopeDialog";
import "./RecommendationSettings.css";

const defaults: RecommendationPreferences = {
  engine: "algorithm",
  weights: [],
  accumulation: [],
};

// Selecting the same rules in a different order doesn't change the settings.
function preferenceKey(prefs: RecommendationPreferences) {
  return JSON.stringify([
    prefs.engine ?? "algorithm",
    prefs.weights.map((t) => [targetKey(t), t.weight]).sort(),
    prefs.accumulation.map(targetKey).sort(),
  ]);
}

function scopeCount(targets: RecommendationTarget[]) {
  const subjects = targets.filter((t) => t.chapterId === undefined).length;
  const chapters = targets.length - subjects;
  return [subjects && `${subjects} 个科目`, chapters && `${chapters} 个章节`]
    .filter(Boolean)
    .join("、");
}

export function RecommendationSettings({
  catalog,
  changed,
}: {
  catalog: Catalog;
  changed?: () => void;
}) {
  const resource = useResource(api.recommendationPreferences);
  const assistant = useResource(api.health, [], { domains: ["settings"] });
  const cli =
    import.meta.env.MODE !== "native" &&
    assistant.data?.assistantMode === "cli";
  const [draft, setDraft] = useState<RecommendationPreferences>(defaults);
  const [persisted, setPersisted] =
    useState<RecommendationPreferences>(defaults);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const engineName = useId();
  const banks = useMemo(() => {
    const order = new Map(catalog.subjects.map(({ id }, index) => [id, index]));
    return catalog.banks.map((bank) => ({
      ...bank,
      subjects: [...bank.subjects].sort(
        (a, b) =>
          (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size),
      ),
    }));
  }, [catalog]);
  const dirty = preferenceKey(draft) !== preferenceKey(persisted);
  useEffect(() => {
    if (resource.data) {
      const prefs = {
        ...resource.data,
        weights: resource.data.weights.filter(
          (rule) => rule.weight !== 1 || rule.chapterId !== undefined,
        ),
      };
      setDraft(prefs);
      setPersisted(prefs);
    }
  }, [resource.data]);

  const edit = (next: RecommendationPreferences) => {
    setDraft(next);
    setSaved(false);
    setError("");
  };
  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.saveRecommendationPreferences(draft);
      setDraft(result);
      setPersisted(result);
      setSaved(true);
      setOpen(false);
      changed?.();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const engines = [
    {
      value: "algorithm",
      title: "直接推荐",
      icon: ChartNoAxesColumn,
      detail: "根据练习记录和各章节的掌握情况选题。",
    },
    {
      value: "codex",
      title: cli ? "Codex CLI 推荐" : "ChatGPT 推荐",
      icon: Sparkles,
      detail: !assistant.data?.codexAvailable
        ? "连接 AI 学习助手后可用。未连接时使用直接推荐。"
        : cli
          ? "由服务器上的 Codex 根据候选题和章节统计选题。"
          : "将候选题和章节统计发送给 ChatGPT，使用你的套餐额度。",
    },
  ] as const;

  return (
    <Panel
      title="推荐与积累背诵"
      className="recommendation-settings"
      action={
        !resource.loading &&
        !resource.error && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => setOpen(true)}
          >
            <SlidersHorizontal />
            管理范围
          </Button>
        )
      }
    >
      {resource.loading ? (
        <Loading />
      ) : resource.error ? (
        <ErrorState message={resource.error} retry={resource.reload} />
      ) : (
        <div data-pending-edit={dirty || busy || undefined}>
          <fieldset className="recommendation-engine" disabled={busy}>
            <legend>推荐方式</legend>
            <div className="engine-options">
              {engines.map(({ value, title, icon: Icon, detail }) => (
                <label key={value} className="engine-option">
                  <Icon size={18} aria-hidden="true" />
                  <strong>{title}</strong>
                  <input
                    type="radio"
                    name={engineName}
                    value={value}
                    aria-label={title}
                    aria-describedby={engineName + value}
                    checked={(draft.engine ?? "algorithm") === value}
                    onChange={() => edit({ ...draft, engine: value })}
                  />
                  <span id={engineName + value}>{detail}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <dl className="recommendation-scope-summary">
            <div>
              <dt>
                <ListFilter size={16} />
                推荐频率
              </dt>
              <dd>
                {draft.weights.length
                  ? `已调整 ${scopeCount(draft.weights)}`
                  : "全部正常"}
              </dd>
            </div>
            <div>
              <dt>
                <BookMarked size={16} />
                积累背诵
              </dt>
              <dd>{scopeCount(draft.accumulation) || "尚未选择范围"}</dd>
            </div>
          </dl>
          {error && !open && <Alert severity="error">{error}</Alert>}
          <div className="recommendation-settings-footer">
            <span role="status">
              {dirty
                ? "有未保存的更改"
                : saved
                  ? "已保存，换题后生效"
                  : "保存后，下次换题时生效"}
            </span>
            {dirty && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => edit(persisted)}
              >
                撤销更改
              </Button>
            )}
            <Button size="sm" onClick={save} disabled={busy || !dirty}>
              <Save />
              {busy ? "正在保存…" : "保存设置"}
            </Button>
          </div>
          <RecommendationScopeDialog
            banks={banks}
            open={open}
            draft={draft}
            edit={edit}
            busy={busy}
            dirty={dirty}
            error={error}
            close={() => {
              if (!busy) setOpen(false);
            }}
            save={save}
          />
        </div>
      )}
    </Panel>
  );
}
