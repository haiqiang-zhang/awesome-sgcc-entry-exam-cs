import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
} from "@/components/controls";
import { Button } from "@/components/ui/button";
import { ArrowRight, X } from "lucide-react";
import {
  correctionFilterLabels,
  type CorrectionFilter,
} from "../../shared/wrong-review";
import { api } from "../api";
import "./CorrectionPracticeDialog.css";

interface CorrectionSettings {
  filter: CorrectionFilter;
  verifiedOnly: boolean;
  random: boolean;
}

export interface CorrectionPracticeDialogProps {
  open: boolean;
  onClose: () => void;
  scope: Record<string, string>;
  scopeLabels: string[];
  initialFilter?: CorrectionFilter;
  initialVerifiedOnly?: boolean;
  initialRandom?: boolean;
  onStart: (settings: CorrectionSettings) => void | Promise<void>;
}

const preferenceKey = "sgcc.correction-practice.settings.v1";
const filters: CorrectionFilter[] = [
  "wrong",
  "corrected",
  "correction-failed",
  "all-wrong",
];
const filterDescriptions: Record<CorrectionFilter, string> = {
  wrong: "当前尚未订正的错题，包含订正仍错的题目。",
  corrected: "已订正的错题，可再次复习。",
  "correction-failed":
    "仍未订正，且最近一次可判分的订正答错；未判分作答不计入。",
  "all-wrong": "包含未订正与已订正的错题。",
};

function readPreferences(): Pick<
  CorrectionSettings,
  "verifiedOnly" | "random"
> {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || "null");
    return {
      verifiedOnly: saved?.verifiedOnly !== false,
      random: saved?.random !== false,
    };
  } catch {
    return { verifiedOnly: true, random: true };
  }
}

/** A correction round has its own status scope, independent of general practice. */
export function CorrectionPracticeDialog(props: CorrectionPracticeDialogProps) {
  const titleId = useId();
  const startPending = useRef(false);
  return (
    <Dialog
      open={props.open}
      onClose={() => {
        if (!startPending.current) props.onClose();
      }}
      fullWidth
      maxWidth="sm"
      className="correction-practice-dialog"
      aria-labelledby={titleId}
    >
      {props.open && (
        <CorrectionPracticeSettings
          {...props}
          titleId={titleId}
          startPending={startPending}
        />
      )}
    </Dialog>
  );
}

function CorrectionPracticeSettings({
  onClose,
  scope,
  scopeLabels,
  initialFilter,
  initialVerifiedOnly,
  initialRandom,
  onStart,
  titleId,
  startPending,
}: CorrectionPracticeDialogProps & {
  titleId: string;
  startPending: { current: boolean };
}) {
  const [settings, setSettings] = useState<CorrectionSettings>(() => {
    const saved = readPreferences();
    return {
      // A new round follows the page scope, never a previous modal's status.
      filter: initialFilter ?? "wrong",
      verifiedOnly: initialVerifiedOnly ?? saved.verifiedOnly,
      random: initialRandom ?? saved.random,
    };
  });
  const [preview, setPreview] = useState<{
    key: string;
    total?: number;
    error?: string;
  }>();
  const [retry, setRetry] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string>();
  const mounted = useRef(true);
  const startController = useRef<AbortController | null>(null);
  const scopeKey = JSON.stringify(
    Object.entries(scope).sort(([a], [b]) => a.localeCompare(b)),
  );
  const params = useMemo(
    () => ({
      ...Object.fromEntries(JSON.parse(scopeKey) as [string, string][]),
      filter: settings.filter,
      attemptStatus: "all",
      verifiedOnly: String(settings.verifiedOnly),
    }),
    [scopeKey, settings.filter, settings.verifiedOnly],
  );
  const key = JSON.stringify(params);
  const currentKey = useRef(key);
  currentKey.current = key;
  const currentPreview = preview?.key === key ? preview : undefined;
  const loading = !currentPreview;
  const total = currentPreview?.total;
  const error = currentPreview?.error;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      startController.current?.abort();
      startPending.current = false;
    };
  }, [startPending]);
  useEffect(() => {
    try {
      localStorage.setItem(
        preferenceKey,
        JSON.stringify({
          verifiedOnly: settings.verifiedOnly,
          random: settings.random,
        }),
      );
    } catch {
      // Storage restrictions must not prevent correction.
    }
  }, [settings.verifiedOnly, settings.random]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setPreview(undefined);
    setStartError(undefined);
    api.questionCount(params, controller.signal).then(
      (value) => {
        if (active) setPreview({ key, total: value.total });
      },
      (reason: Error) => {
        if (active) setPreview({ key, error: reason.message });
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [params, key, retry]);

  const start = async () => {
    if (loading || error || !total || startPending.current) return;
    startPending.current = true;
    startController.current = new AbortController();
    setStarting(true);
    setStartError(undefined);
    try {
      const latest = await api.questionCount(
        params,
        startController.current.signal,
      );
      if (!mounted.current || currentKey.current !== key) return;
      setPreview({ key, total: latest.total });
      if (latest.total > 0) await onStart(settings);
    } catch (reason) {
      if (mounted.current && currentKey.current === key)
        setStartError((reason as Error).message || "无法开始订正，请重试。");
    } finally {
      if (mounted.current) {
        startPending.current = false;
        setStarting(false);
      }
    }
  };

  return (
    <>
      <DialogTitle
        id={`${titleId}-container`}
        className="correction-practice-title"
      >
        <span id={titleId}>设置订正</span>
        <IconButton
          aria-label="关闭订正设置"
          onClick={onClose}
          disabled={starting}
          size="small"
        >
          <X size={20} />
        </IconButton>
      </DialogTitle>
      <DialogContent className="correction-practice-content">
        <div className="correction-practice-section-label">当前范围</div>
        <div
          className="correction-practice-scope"
          data-testid="correction-practice-scope"
        >
          {scopeLabels.map((label, index) => (
            <Chip
              key={`${index}-${label}`}
              label={label}
              size="small"
              variant="outlined"
            />
          ))}
        </div>

        <Box component="fieldset" className="correction-practice-status">
          <legend className="correction-practice-section-label">
            订正范围
          </legend>
          <ToggleButtonGroup
            exclusive
            fullWidth
            value={settings.filter}
            aria-label="订正范围"
            disabled={starting}
            onChange={(_, filter: CorrectionFilter | null) => {
              if (filter) setSettings((current) => ({ ...current, filter }));
            }}
          >
            {filters.map((filter) => (
              <ToggleButton key={filter} value={filter}>
                {correctionFilterLabels[filter]}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <p className="correction-practice-helper">
            {filterDescriptions[settings.filter]}
          </p>
        </Box>

        <div className="correction-practice-options">
          <div className="correction-practice-order">
            <span className="correction-practice-section-label">出题顺序</span>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={settings.random ? "random" : "sequential"}
              aria-label="出题顺序"
              disabled={starting}
              onChange={(_, value: string | null) => {
                if (value)
                  setSettings((current) => ({
                    ...current,
                    random: value === "random",
                  }));
              }}
            >
              <ToggleButton value="random">随机</ToggleButton>
              <ToggleButton value="sequential">顺序</ToggleButton>
            </ToggleButtonGroup>
          </div>
          <div className="correction-practice-verified">
            <FormControlLabel
              labelPlacement="start"
              label="仅含可判分题目"
              control={
                <Switch
                  checked={settings.verifiedOnly}
                  disabled={starting}
                  onChange={(_, checked) =>
                    setSettings((current) => ({
                      ...current,
                      verifiedOnly: checked,
                    }))
                  }
                />
              }
            />
            <p className="correction-practice-helper">
              答案待验证的题目不参与自动订正。
            </p>
          </div>
        </div>

        <div
          className="correction-practice-count"
          data-testid="correction-practice-count"
          role="status"
          aria-live="polite"
        >
          {loading || starting ? (
            <>
              <CircularProgress size={16} />
              <span>{starting ? "正在确认题目…" : "正在统计…"}</span>
            </>
          ) : error ? (
            <span>暂时无法统计题数</span>
          ) : (
            <span>
              本轮 <strong>{total}</strong> 道题
            </span>
          )}
          <span className="correction-practice-count-note">本轮不重复出题</span>
        </div>
        {error && (
          <Alert
            severity="error"
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRetry((value) => value + 1)}
              >
                重试
              </Button>
            }
          >
            {error}
          </Alert>
        )}
        {startError && <Alert severity="error">{startError}</Alert>}
        {total === 0 && !loading && !error && (
          <Alert severity="info">没有符合条件的题目，请调整订正范围。</Alert>
        )}
      </DialogContent>
      <DialogActions className="correction-practice-actions">
        <Button variant="ghost" onClick={onClose} disabled={starting}>
          取消
        </Button>
        <Button
          variant="default"
          onClick={start}
          disabled={loading || starting || !!error || !total}
        >
          {starting ? "正在确认…" : "开始订正"}

          <ArrowRight size={17} />
        </Button>
      </DialogActions>
    </>
  );
}
