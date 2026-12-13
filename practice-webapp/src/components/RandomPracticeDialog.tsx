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
import type { AttemptStatus } from "../../shared/practice";
import { api } from "../api";
import "./RandomPracticeDialog.css";

type Settings = { attemptStatus: AttemptStatus; verifiedOnly: boolean };
export interface RandomPracticeDialogProps {
  open: boolean;
  onClose: () => void;
  scope: Record<string, string>;
  scopeLabels: string[];
  initialAttemptStatus?: AttemptStatus;
  initialVerifiedOnly?: boolean;
  onStart: (settings: Settings) => void;
}
const preferenceKey = "sgcc.random-practice.settings.v1";
const attemptOptions: { value: AttemptStatus; label: string }[] = [
  { value: "all", label: "全部题目" },
  { value: "unattempted", label: "未作答" },
  { value: "attempted", label: "已作答" },
];

function readPreferences(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey) || "null");
    return {
      attemptStatus: attemptOptions.some(
        (item) => item.value === saved?.attemptStatus,
      )
        ? saved.attemptStatus
        : "all",
      verifiedOnly: saved?.verifiedOnly === true,
    };
  } catch {
    return { attemptStatus: "all", verifiedOnly: false };
  }
}

/** Keep the form mounted only while open, so reopening starts with fresh counts. */
export function RandomPracticeDialog(props: RandomPracticeDialogProps) {
  const titleId = useId();
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      fullWidth
      maxWidth="sm"
      className="random-practice-dialog"
      aria-labelledby={titleId}
    >
      <DialogTitle className="random-practice-title">
        <span id={titleId}>设置随机练习</span>
        <IconButton
          aria-label="关闭随机练习设置"
          onClick={props.onClose}
          size="small"
        >
          <X size={20} />
        </IconButton>
      </DialogTitle>
      {props.open && <RandomPracticeSettings {...props} />}
    </Dialog>
  );
}

function RandomPracticeSettings({
  onClose,
  scope,
  scopeLabels,
  initialAttemptStatus,
  initialVerifiedOnly,
  onStart,
}: RandomPracticeDialogProps) {
  const [settings, setSettings] = useState<Settings>(() => {
    const saved = readPreferences();
    return {
      attemptStatus: initialAttemptStatus ?? saved.attemptStatus,
      verifiedOnly: initialVerifiedOnly ?? saved.verifiedOnly,
    };
  });
  const [preview, setPreview] = useState<{
    key: string;
    total?: number;
    error?: string;
  }>();
  const [retry, setRetry] = useState(0);
  const [starting, setStarting] = useState(false);
  const startPending = useRef(false);
  const mounted = useRef(true);
  // Parents may recreate their scope object on every render.
  const scopeKey = JSON.stringify(
    Object.entries(scope).sort(([a], [b]) => a.localeCompare(b)),
  );
  const params = useMemo(
    () => ({
      ...Object.fromEntries(JSON.parse(scopeKey) as [string, string][]),
      attemptStatus: settings.attemptStatus,
      verifiedOnly: String(settings.verifiedOnly),
    }),
    [scopeKey, settings.attemptStatus, settings.verifiedOnly],
  );
  const key = JSON.stringify(params);
  const currentKey = useRef(key);
  currentKey.current = key;
  const currentPreview = preview?.key === key ? preview : undefined;
  const loading = !currentPreview;
  const total = currentPreview?.total;
  const error = currentPreview?.error;
  const conflictingScope =
    scope.filter === "answer-provisional" && settings.verifiedOnly;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(settings));
    } catch {
      // Storage restrictions must not prevent a practice session.
    }
  }, [settings]);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setPreview(undefined);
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
    if (loading || error || !total || conflictingScope || startPending.current)
      return;
    startPending.current = true;
    setStarting(true);
    try {
      // Another tab/device may have answered questions since the preview loaded.
      const latest = await api.questionCount(params);
      if (!mounted.current || currentKey.current !== key) return;
      setPreview({ key, total: latest.total });
      if (latest.total > 0) onStart(settings);
    } catch (reason) {
      if (mounted.current && currentKey.current === key)
        setPreview({ key, error: (reason as Error).message });
    } finally {
      startPending.current = false;
      if (mounted.current) setStarting(false);
    }
  };

  return (
    <>
      <DialogContent className="random-practice-content">
        <div className="random-practice-section-label">当前范围</div>
        <div
          className="random-practice-scope"
          data-testid="random-practice-scope"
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
        <Box component="fieldset" className="random-practice-attempts">
          <legend className="random-practice-section-label">作答范围</legend>
          <ToggleButtonGroup
            value={settings.attemptStatus}
            exclusive
            fullWidth
            aria-label="作答范围"
            disabled={starting}
            onChange={(_, value: AttemptStatus | null) => {
              if (value)
                setSettings((current) => ({
                  ...current,
                  attemptStatus: value,
                }));
            }}
          >
            {attemptOptions.map(({ value, label }) => (
              <ToggleButton key={value} value={value}>
                {label}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <p className="random-practice-helper">已作答包含答对与答错。</p>
        </Box>
        <div className="random-practice-verified">
          <FormControlLabel
            labelPlacement="start"
            label="仅练习答案已验证"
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
          <p className="random-practice-helper">仅包含可自动判分的题目。</p>
        </div>
        <div
          className="random-practice-count"
          data-testid="random-practice-count"
          role="status"
          aria-live="polite"
        >
          {loading || starting ? (
            <>
              <CircularProgress size={20} />
              <span>
                {starting ? "正在确认最新题数…" : "正在统计本轮题目…"}
              </span>
            </>
          ) : error ? (
            <span>暂时无法统计题数</span>
          ) : (
            <>
              <strong>{total}</strong>
              <span>道符合条件</span>
            </>
          )}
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
        {conflictingScope ? (
          <Alert severity="info">
            当前筛选为“答案待验证”，请关闭此开关或更改筛选。
          </Alert>
        ) : (
          total === 0 &&
          !loading &&
          !error && (
            <Alert severity="info">没有符合条件的题目，请调整筛选。</Alert>
          )
        )}
        <p className="random-practice-round-note">
          本轮不重复出题；新一轮重新筛选。
        </p>
      </DialogContent>
      <DialogActions className="random-practice-actions">
        <Button variant="ghost" onClick={onClose}>
          取消
        </Button>
        <Button
          variant="default"
          onClick={start}
          disabled={
            loading || starting || !!error || !total || conflictingScope
          }
        >
          {starting ? "正在确认…" : "开始随机练习"}

          <ArrowRight size={17} />
        </Button>
      </DialogActions>
    </>
  );
}
