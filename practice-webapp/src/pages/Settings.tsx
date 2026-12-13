import "../practice/recitation.css";
import "./Settings.css";
import { RecommendationSettings } from "../components/RecommendationSettings";
import { useEffect, useState } from "react";
import { Alert, Chip, TextField } from "@/components/controls";
import { Button } from "@/components/ui/button";
import {
  Database,
  Download,
  ExternalLink,
  FileJson,
  RefreshCw,
  Save,
  ShieldCheck,
} from "lucide-react";
import type { Catalog } from "../../shared/types";
import { api, navigate, useResource } from "../api";
import { ErrorState, Loading, Panel } from "../components/Common";

import { PwaInstall, PwaUpdateNotice } from "../pwa/PwaProvider";
import { useObsidianStatus } from "../components/ObsidianDialog";

export function Settings({
  catalog,
  changed,
}: {
  catalog: Catalog;
  changed?: () => void;
}) {
  const settings = useResource(api.settings);
  const health = useResource(api.health);
  const obsidian = useObsidianStatus();
  const [vault, setVault] = useState("");
  const [skill, setSkill] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (settings.data) {
      setVault(settings.data.vaultPath);
      setSkill(settings.data.skillPath);
    }
  }, [settings.data]);
  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api.saveSettings({ vaultPath: vault, skillPath: skill });
      setMessage("设置已保存");
      obsidian.reload();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const synchronize = async () => {
    setSyncBusy(true);
    setError("");
    setMessage("");
    try {
      const status = await api.obsidianSync();
      if (status.syncError) setError(status.syncError);
      else setMessage(status.syncing ? "已开始同步。" : "同步已完成。");
      obsidian.reload();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSyncBusy(false);
    }
  };
  return (
    <div className="settings-workspace">
      {import.meta.env.MODE !== "native" && (
        <Panel title="PWA 管理">
          <PwaInstall />
          <PwaUpdateNotice />
        </Panel>
      )}
      <RecommendationSettings catalog={catalog} changed={changed} />
      <div className="settings-layout">
        <div>
          <Panel
            title="Codex 与 Obsidian"
            subtitle="题目讲解与笔记同步。"
            className="obsidian-settings"
            action={
              <div className="obsidian-status-chips">
                <Chip
                  size="small"
                  label={
                    health.loading
                      ? "Codex 检测中"
                      : health.data?.codexAvailable
                        ? "Codex 已连接"
                        : "Codex 未连接"
                  }
                  color={health.data?.codexAvailable ? "success" : "default"}
                  variant="outlined"
                />
                <Chip
                  size="small"
                  label={
                    obsidian.loading && !obsidian.data
                      ? "Obsidian 检测中"
                      : obsidian.data?.connected
                        ? "Obsidian 已连接"
                        : "Obsidian 未连接"
                  }
                  color={obsidian.data?.connected ? "success" : "default"}
                  variant="outlined"
                />
              </div>
            }
          >
            {health.error && <Alert severity="warning">{health.error}</Alert>}
            {settings.loading ? (
              <Loading />
            ) : settings.error ? (
              <ErrorState message={settings.error} retry={settings.reload} />
            ) : (
              <div className="settings-form">
                <div
                  className="obsidian-status"
                  aria-label="Obsidian 连接与同步状态"
                >
                  <dl>
                    <dt>服务器仓库</dt>
                    <dd>
                      <code>{obsidian.data?.vaultPath || "尚未连接仓库"}</code>
                    </dd>
                    <dt>笔记保存目录</dt>
                    <dd>
                      {obsidian.data?.noteFolder ||
                        "SGCC Entry Exam/题库学习笔记"}
                    </dd>
                    <dt>同步状态</dt>
                    <dd>
                      {obsidian.statusUncertain
                        ? "同步状态待确认"
                        : obsidian.data?.syncing
                          ? "正在同步…"
                          : obsidian.data?.syncError
                            ? "上次同步失败"
                            : obsidian.data?.connected
                              ? obsidian.data.lastSyncedAt
                                ? "已同步"
                                : "已就绪"
                              : "等待连接"}
                    </dd>
                    <dt>上次成功同步</dt>
                    <dd>
                      {obsidian.data?.lastSyncedAt
                        ? new Date(obsidian.data.lastSyncedAt).toLocaleString(
                            "zh-CN",
                            { timeZone: "Asia/Shanghai", hour12: false },
                          )
                        : "暂无同步记录"}
                    </dd>
                  </dl>
                  {obsidian.error && (
                    <Alert severity="warning">{obsidian.error}</Alert>
                  )}
                  {!obsidian.online && (
                    <Alert severity="info">离线，联网后更新同步状态。</Alert>
                  )}
                  {!obsidian.statusUncertain && obsidian.data?.syncError && (
                    <Alert severity="warning">{obsidian.data.syncError}</Alert>
                  )}
                  <div className="obsidian-actions">
                    <Button
                      variant="outline"
                      onClick={() => {
                        obsidian.reload();
                        health.reload();
                      }}
                      disabled={obsidian.loading || health.loading}
                    >
                      <RefreshCw size={16} />
                      刷新连接状态
                    </Button>
                    <Button
                      variant="outline"
                      onClick={synchronize}
                      disabled={
                        syncBusy ||
                        !obsidian.online ||
                        (!obsidian.statusUncertain && obsidian.data?.syncing) ||
                        !obsidian.data?.connected
                      }
                    >
                      <RefreshCw size={16} />

                      {syncBusy ||
                      (!obsidian.statusUncertain && obsidian.data?.syncing)
                        ? "正在同步…"
                        : "同步 Obsidian"}
                    </Button>
                  </div>
                </div>
                <TextField
                  label="服务器 Obsidian 仓库路径"
                  value={vault}
                  onChange={(e) => setVault(e.target.value)}
                  fullWidth
                  helperText="服务器仓库的绝对路径。"
                  placeholder="/path/to/vault"
                />
                <details className="obsidian-yanki-details">
                  <summary>
                    Yanki 制卡设置 ·{" "}
                    {obsidian.data?.yankiAvailable ? "已配置" : "尚未配置"}
                  </summary>
                  <Alert severity="info">
                    {obsidian.data?.yankiReason ||
                      "需要 Yanki 插件和制卡技能。"}
                    笔记同步不包含 Anki 卡片。
                  </Alert>
                  <TextField
                    label="add-yanki-flashcards 技能路径"
                    value={skill}
                    onChange={(e) => setSkill(e.target.value)}
                    fullWidth
                    helperText="可选，服务器上 SKILL.md 的绝对路径。"
                    placeholder="/path/to/SKILL.md"
                  />
                </details>
                {error && <Alert severity="error">{error}</Alert>}
                {message && <Alert severity="success">{message}</Alert>}
                <Button variant="default" onClick={save} disabled={saving}>
                  <Save size={16} />

                  {saving ? "正在保存…" : "保存设置"}
                </Button>
              </div>
            )}
          </Panel>
          <Panel title="数据备份">
            <div className="backup-option">
              <span className="backup-icon">
                <Database size={23} />
              </span>
              <div>
                <h3>完整备份</h3>
                <p>SQLite 数据库，包含全部学习记录。</p>
              </div>
              <Button variant="outline" asChild>
                <a href="/api/backup" download>
                  {<Download size={16} />}
                  备份
                </a>
              </Button>
            </div>
            <div className="backup-option">
              <span className="backup-icon gold">
                <FileJson size={23} />
              </span>
              <div>
                <h3>导出学习记录</h3>
                <p>JSON 格式。</p>
              </div>
              <Button variant="outline" asChild>
                <a href="/api/export" download>
                  {<Download size={16} />}
                  导出
                </a>
              </Button>
            </div>
          </Panel>
        </div>
        <aside>
          <Panel title="题库">
            <div className="source-stats">
              <strong>{catalog.total.toLocaleString()}</strong>
              <span>
                道题 · {catalog.banks.length} 个题库 · {catalog.subjects.length}{" "}
                个科目
              </span>
            </div>
            <div className="settings-bank-list">
              {catalog.banks.map((bank) => (
                <Button
                  variant="ghost"
                  className="h-auto w-full justify-between whitespace-normal text-left"
                  key={bank.id}
                  onClick={() => navigate("library", { bank: bank.id })}
                >
                  <span>
                    {bank.name}
                    <small>
                      {bank.count.toLocaleString()} 道 · {bank.subjects.length}{" "}
                      个科目
                    </small>
                  </span>
                  <ExternalLink size={14} />
                </Button>
              ))}
            </div>
          </Panel>
          <div className="privacy-note">
            <ShieldCheck size={20} />
            <div>
              <strong>学习数据保存</strong>
              <p>学习记录保存在服务器。</p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
