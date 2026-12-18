import type { CareState, Diagnosis } from '../main/care';

/** 主进程广播的照料快照，两个渲染进程共用同一份字段约定 */
export interface GrowthView {
  stage: 'loli' | 'girl' | 'lady';
  name: string;
  label: string;
  emoji: string;
}

export interface IllnessView {
  id: string;
  severity: number;
  diagnosed: boolean;
  symptom: string;
}

/**
 * 桌宠命中图：1 表示该格压在立绘上。
 * 窗口整块透明，主进程拿它判断光标是否真的压在人物上，决定要不要让窗口穿透鼠标。
 */
export interface PetHitMask {
  /** 命中图边长（正方形） */
  res: number;
  bits: Uint8Array;
  /** 画布在窗口内的位置，单位 CSS px */
  rect: { left: number; top: number; width: number; height: number };
}

export interface CareStatePayload {
  care: CareState;
  sleeping: boolean;
  wearing?: string | null;
  growth?: GrowthView;
  illness?: IllnessView;
}

export interface PresetView {
  id: string;
  name: string;
  emoji: string;
  enabled: boolean;
  detail: string;
}

export interface CustomReminderView {
  id: string;
  text: string;
  dueAt: number;
  notified: boolean;
}

export interface RemindersView {
  presets: PresetView[];
  custom: CustomReminderView[];
}

export interface SettingsView {
  alwaysOnTop: boolean;
  clickThrough: boolean;
  petScale: number;
}

export interface CareAction {
  type: string;
  id?: string;
  score?: number;
}

export interface CareActionResult {
  ok: boolean;
  message?: string;
  coins?: number;
  diagnosis?: Diagnosis | null;
  fee?: number;
}

export interface PlayPayload {
  stateId: string;
  durationMs: number;
}

/** preload 暴露到 window.jingxi 的完整契约 */
export interface JingxiApi {
  settings: {
    get: () => Promise<SettingsView>;
    update: (patch: Partial<SettingsView>) => Promise<SettingsView>;
    onState: (callback: (settings: SettingsView) => void) => () => void;
  };
  care: {
    get: () => Promise<CareStatePayload>;
    action: (action: CareAction) => Promise<CareActionResult>;
    onState: (callback: (payload: CareStatePayload) => void) => () => void;
  };
  reminders: {
    get: () => Promise<RemindersView>;
    toggle: (id: string) => Promise<RemindersView>;
    add: (text: string, minutes: number) => Promise<RemindersView>;
    remove: (id: string) => Promise<RemindersView>;
    onState: (callback: (payload: RemindersView) => void) => () => void;
  };
  pet: {
    dragStart: (x: number, y: number) => void;
    dragMove: (x: number, y: number) => void;
    dragEnd: () => void;
    /** 立绘命中图 + 画布在窗口内的位置：主进程据此判断光标是否压在立绘上，决定要不要让窗口穿透 */
    mask: (mask: PetHitMask) => void;
    contextMenu: () => void;
    onPlay: (callback: (payload: PlayPayload) => void) => () => void;
    onBubble: (callback: (text: string) => void) => () => void;
  };
  dashboard: {
    close: () => void;
    open: () => void;
    onTab: (callback: (tab: string) => void) => () => void;
  };
  quit: () => void;
}

declare global {
  interface Window {
    jingxi: JingxiApi;
    /** QA 钩子：把当前存档状态读出来做断言 */
    __jingxiCare?: () => CareState;
  }
}
