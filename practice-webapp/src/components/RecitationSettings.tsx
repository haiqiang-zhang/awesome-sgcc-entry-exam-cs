import { useEffect, useState } from "react";
import { Alert, Autocomplete, TextField } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { BookOpen, Save } from "lucide-react";
import type { Catalog } from "../../shared/types";
import { emptyRecitationPreferences } from "../../shared/recitation";
import { api, useResource } from "../api";
import { Panel, ErrorState, Loading } from "./Common";

export function RecitationSettings({
  catalog,
  changed,
}: {
  catalog: Catalog;
  changed?: () => void;
}) {
  const resource = useResource(api.recitationPreferences);
  const [value, setValue] = useState(emptyRecitationPreferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (resource.data) setValue(resource.data);
  }, [resource.data]);
  return (
    <Panel
      title="背诵模式"
      subtitle="直接查看答案与解析，不计入学习统计。"
      className="recitation-settings"
      action={<BookOpen size={22} />}
    >
      {resource.loading ? (
        <Loading />
      ) : resource.error ? (
        <ErrorState message={resource.error} retry={resource.reload} />
      ) : (
        <>
          <div className="recitation-scope-fields">
            {(["bankIds", "subjectIds"] as const).map((key) => {
              const options =
                key === "bankIds" ? catalog.banks : catalog.subjects;
              return (
                <Autocomplete
                  key={key}
                  multiple
                  disabled={busy}
                  options={options.map((o) => o.id)}
                  value={value[key]}
                  getOptionLabel={(id) =>
                    options.find((o) => o.id === id)?.name ?? id
                  }
                  onChange={(_, ids) => {
                    setValue((v) => ({ ...v, [key]: ids }));
                    setSaved(false);
                  }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label={key === "bankIds" ? "按题库启用" : "按科目启用"}
                      helperText={
                        key === "bankIds"
                          ? "包含全部科目。"
                          : "适用于所有题库。"
                      }
                    />
                  )}
                />
              );
            })}
          </div>
          <p className="muted">题库与科目范围合并生效。</p>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <div className="recitation-settings-actions">
            <Button
              variant="default"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                setSaved(false);
                try {
                  setValue(await api.saveRecitationPreferences(value));
                  setSaved(true);
                  changed?.();
                } catch (reason) {
                  setError((reason as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Save size={17} />

              {busy ? "正在保存…" : "保存背诵设置"}
            </Button>
            <span role="status">{saved ? "背诵设置已保存" : ""}</span>
          </div>
        </>
      )}
    </Panel>
  );
}
