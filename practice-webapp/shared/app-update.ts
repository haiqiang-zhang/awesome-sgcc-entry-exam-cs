export type UpdateTarget =
  "macOS-arm64.dmg" | "macOS-x64.dmg" | "Windows-x64.exe" | "Android.apk";
export type UpdateAction = "auto" | "check" | "download" | "cancel" | "install";
export interface UpdateState {
  current: string;
  target: UpdateTarget;
  phase: "idle" | "checking" | "downloading" | "ready" | "installing";
  checkedAt?: number;
  retryAt?: number;
  version?: string;
  size?: number;
  received: number;
  error?: string;
  notice?: string;
}
