export const OBSIDIAN_NOTE_FOLDER = "SGCC Entry Exam/题库学习笔记";

export interface ObsidianBridgeStatus {
  installed: boolean;
  connected: boolean;
  vaultPath: string;
  noteFolder: string;
  syncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
}

export interface ObsidianStatus extends ObsidianBridgeStatus {
  yankiAvailable: boolean;
  yankiReason: string;
}

export interface ObsidianNotePreview {
  markdown: string;
  path: string;
}

export interface ObsidianNoteResult {
  path: string;
  created: boolean;
  sync: ObsidianStatus;
}
