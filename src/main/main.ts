import { app, BrowserWindow, Menu, Notification, Tray, ipcMain, nativeImage, screen } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  buyCosmetic,
  buyItem,
  checkGrowth,
  claimTask,
  createState,
  finishGame,
  GROWTH,
  growthOf,
  hospitalize,
  interact,
  isSleeping,
  JOBS,
  LESSONS,
  migrateState,
  settle,
  startJob,
  startSleep,
  symptomText,
  useItem,
  visitDoctor,
  wakeUp,
  type CareState,
  type InteractionId,
} from './care';
import { currentSlotHits, PRESETS } from './reminders';
import type { PetHitMask } from '../shared/api';

const BASE_SIZE = 220;
const SIZES = [0.65, 0.8, 1, 1.2];

// 透明窗口在部分 Windows + 显卡组合下会漏帧闪白（DWM 合成偶发丢帧）。
// 这两种都是合成层级的开关，必须在 app ready 之前设置。
const RENDER_MODE = process.env.JINGXI_RENDER;
if (RENDER_MODE === 'software') {
  app.disableHardwareAcceleration();
} else if (RENDER_MODE === 'nocpu') {
  app.commandLine.appendSwitch('disable-gpu-compositing');
}

// Windows 上不设置 AppUserModelID，系统通知会被静默丢弃（提醒功能全靠它）
app.setAppUserModelId('com.jingxi.pet');

interface Settings {
  alwaysOnTop: boolean;
  clickThrough: boolean;
  petScale: number;
  x: number | null;
  y: number | null;
}

interface CustomReminder {
  id: string;
  text: string;
  dueAt: number;
  notified: boolean;
}

interface ReminderStore {
  enabled: Record<string, boolean>;
  fired: Record<string, boolean>;
  custom: CustomReminder[];
}

let petWindow: BrowserWindow | null = null;
let dashboardWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let movePersistTimer: ReturnType<typeof setTimeout> | null = null;
/** 上次把 care-state.json 落盘的时刻：连续结算的零头不写盘，最多每 PERSIST_INTERVAL_MS 落一次 */
let lastPersistAt = Date.now();
const PERSIST_INTERVAL_MS = 60_000;
/** 桌宠立绘命中图（渲染进程算好报上来）与当前鼠标穿透状态 */
let petHitMask: PetHitMask | null = null;
let petIgnoring = false;
let petHitTimer: ReturnType<typeof setInterval> | null = null;
/** 命中判定轮询间隔：既要跟手，又不想每秒几十次唤醒 */
const PET_HIT_INTERVAL_MS = 80;

const userDataDir = app.getPath('userData');
mkdirSync(userDataDir, { recursive: true });
const settingsPath = path.join(userDataDir, 'settings.json');
const carePath = path.join(userDataDir, 'care-state.json');
const remindersPath = path.join(userDataDir, 'reminders.json');

function readJson<T>(file: string, fallback: T): T {
  try {
    if (!existsSync(file)) return fallback;
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    try {
      renameSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {
      // 存档损坏时直接回落默认值
    }
    return fallback;
  }
}

function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  renameSync(tmp, file);
}

const rendererLogPath = path.join(userDataDir, 'renderer.log');

function logLine(tag: string, text: string): void {
  try {
    writeFileSync(rendererLogPath, `[${new Date().toISOString()}] [${tag}] ${text}\n`, { flag: 'a' });
  } catch {
    // 日志失败不影响运行
  }
}

function attachRendererLog(win: BrowserWindow, tag: string): void {
  win.webContents.on(
    'console-message' as never,
    ((...args: unknown[]) => {
      const detail = args[1] as { level?: unknown; message?: string; lineNumber?: number; sourceId?: string } | undefined;
      if (detail && typeof detail === 'object' && typeof detail.message === 'string') {
        logLine(tag, `console ${String(detail.level)} ${detail.message} @${detail.sourceId ?? ''}:${detail.lineNumber ?? 0}`);
        return;
      }
      logLine(
        tag,
        `console ${args
          .slice(1)
          .map((item) => String(item))
          .join(' ')}`,
      );
    }) as never,
  );
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    logLine(tag, `preload-error ${preloadPath} ${error.message}`);
  });
  win.webContents.on('did-fail-load', (_event, code, description) => {
    logLine(tag, `did-fail-load ${code} ${description}`);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    logLine(tag, `render-process-gone ${details.reason}`);
  });
}

let settings: Settings = {
  alwaysOnTop: true,
  clickThrough: false,
  petScale: 0.8,
  x: null,
  y: null,
  ...readJson<Partial<Settings>>(settingsPath, {}),
};
if (!SIZES.includes(settings.petScale)) settings.petScale = 0.8;

let careState: CareState = migrateState(readJson<Partial<CareState> | null>(carePath, null));
let reminders: ReminderStore = { enabled: {}, fired: {}, custom: [], ...readJson<Partial<ReminderStore>>(remindersPath, {}) };

function persistAll(): void {
  writeJson(settingsPath, settings);
  writeJson(carePath, careState);
  writeJson(remindersPath, reminders);
}

function petSize(): number {
  return Math.round(BASE_SIZE * settings.petScale);
}

/** 窗口比本体高一条，留出气泡区，避免台词盖住脸 */
const BUBBLE_BAND = 1.32;

function petWindowSize(): { width: number; height: number } {
  const size = petSize();
  return { width: size, height: Math.round(size * BUBBLE_BAND) };
}

function sleeping(): boolean {
  if (process.env.JINGXI_SLEEP === '1') return true;
  return isSleeping(careState, Date.now());
}

function broadcast(): void {
  const growth = growthOf(careState.level);
  const payload = {
    care: careState,
    sleeping: sleeping(),
    wearing: careState.wearing,
    growth: { stage: growth.stage, name: growth.name, label: growth.label, emoji: growth.emoji },
    illness: {
      id: careState.illness,
      severity: careState.illnessSeverity,
      diagnosed: careState.diagnosed,
      symptom: symptomText(careState),
    },
  };
  petWindow?.webContents.send('care:state', payload);
  dashboardWindow?.webContents.send('care:state', payload);
}

/**
 * 所有对 careState 的写入都从这里走：
 * 保存 → 广播 → 判断是否刚跨过形态阈值（只庆祝一次，附 60 贝壳币成长礼）。
 */
function commitState(next: CareState): CareState {
  const checked = checkGrowth(next, Date.now());
  careState = checked.state;
  lastPersistAt = Date.now();
  persistAll();
  broadcast();
  if (checked.grown) {
    playState('happy', 2600);
    petBubble(`我长成${checked.grown.label}形态啦，以后叫我${checked.grown.name}。`);
    tray?.setContextMenu(buildMenu());
  }
  return careState;
}

function petBubble(text: string): void {
  petWindow?.webContents.send('pet:bubble', text);
  if (petWindow && !petWindow.isVisible()) petWindow.showInactive();
}

function playState(stateId: string, durationMs: number): void {
  petWindow?.webContents.send('pet:play', { stateId, durationMs });
}

function applyAndPush(result: { state: CareState; message?: string; levelsGained?: number }): CareState {
  commitState(result.state);
  if (result.message) petBubble(result.message);
  if (result.levelsGained) petBubble(`升到 Lv.${careState.level}，${growthOf(careState.level).name}`);
  return careState;
}

function createPetWindow(): void {
  const box = petWindowSize();
  const workArea = screen.getPrimaryDisplay().workArea;
  const x = settings.x ?? workArea.x + workArea.width - box.width - 48;
  const y = settings.y ?? workArea.y + workArea.height - box.height - 48;
  petWindow = new BrowserWindow({
    width: box.width,
    height: box.height,
    x,
    y,
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: false,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: settings.alwaysOnTop,
    title: '鲸汐',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  petWindow.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
  applyPetHitTest();
  attachRendererLog(petWindow, 'pet');
  void petWindow.loadFile(path.join(__dirname, 'renderers/pet/index.html'));
  petWindow.on('moved', () => {
    if (!petWindow) return;
    const pos = petWindow.getPosition();
    settings.x = pos[0] ?? null;
    settings.y = pos[1] ?? null;
    // 拖动时 moved 会高频触发，攒 300ms 再落盘
    if (movePersistTimer) clearTimeout(movePersistTimer);
    movePersistTimer = setTimeout(() => {
      movePersistTimer = null;
      writeJson(settingsPath, settings);
    }, 300);
  });
  petWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      petWindow?.hide();
    }
  });
  petWindow.webContents.on('did-finish-load', () => {
    broadcast();
  });
}

function createDashboardWindow(): void {
  if (dashboardWindow) return;
  dashboardWindow = new BrowserWindow({
    width: 560,
    height: 780,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    skipTaskbar: false,
    title: '鲸汐的小屋',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  void dashboardWindow.loadFile(path.join(__dirname, 'renderers/dashboard/index.html'));
  dashboardWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      dashboardWindow?.hide();
    }
  });
  dashboardWindow.webContents.on('did-finish-load', () => broadcast());
  dashboardWindow.webContents.on('render-process-gone', () => {
    dashboardWindow = null;
  });
}

function showDashboard(tab?: string): void {
  if (!dashboardWindow) createDashboardWindow();
  if (!dashboardWindow) return;
  // 面板浮在最上层，避免点到透明边距时掉到别的窗口后面
  dashboardWindow.setAlwaysOnTop(true, 'floating');
  dashboardWindow.show();
  dashboardWindow.moveTop();
  dashboardWindow.focus();
  broadcast();
  if (tab) openDashboardTab(tab);
}

/** 让小屋切到指定页签：等首帧加载完再发，避免首次打开时指令丢失 */
function openDashboardTab(tab: string): void {
  const win = dashboardWindow;
  if (!win) return;
  const send = (): void => win.webContents.send('dashboard:tab', tab);
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
  else send();
}

function buildMenuTemplate(): MenuItemConstructorOptions[] {
  const asleep = sleeping();
  const ill = careState.illness !== 'none';
  const growth = growthOf(careState.level);
  const nextGrowth = GROWTH.find((entry) => entry.minLevel > careState.level);
  const need = nextGrowth ? nextGrowth.minLevel - careState.level : 0;
  const round = (value: number): number => Math.round(value);

  const info: MenuItemConstructorOptions[] = [
    { label: `${growth.emoji} ${growth.name} · ${growth.label}形态 · Lv.${careState.level}`, enabled: false },
    {
      label: `🍤 ${round(careState.satiety)}　😊 ${round(careState.mood)}　🫧 ${round(careState.cleanliness)}　⚡ ${round(careState.energy)}　❤️ ${round(careState.health)}`,
      enabled: false,
    },
    {
      label: `🐚 ${careState.coins} 贝壳币　💙 ${careState.intimacy}${
        nextGrowth ? `　🌱 再 ${need} 级长成${nextGrowth.label}` : '　🎓 最终形态'
      }`,
      enabled: false,
    },
  ];

  const care: MenuItemConstructorOptions[] = [
    { label: '💗 摸摸头', enabled: !asleep, click: () => runInteraction('pet-head') },
    { label: '🍤 喂磷虾饼干', enabled: !asleep, click: () => runInteraction('feed-krill') },
    { label: '🫧 洗个澡', enabled: !asleep, click: () => runInteraction('bath-bubble') },
  ];

  if (asleep) {
    care.push({ label: '💤 她睡着了，先叫醒再照顾', enabled: false });
  }

  care.push(
    { type: 'separator' },
    ill
      ? { label: `💊 带她看医生（${symptomText(careState)}）`, click: () => runDoctor() }
      : { label: '🩺 诊所与药箱', click: () => showDashboard('clinic') },
  );

  const routine: MenuItemConstructorOptions[] = [
    asleep ? { label: '⏰ 轻声叫醒', click: () => runWake() } : { label: '🌙 让她去睡觉', click: () => runSleep() },
    { label: '🏠 打开鲸汐的小屋', click: () => showDashboard() },
    { label: '⚙️ 打开设置', click: () => showDashboard('settings') },
  ];

  const reminderItems: MenuItemConstructorOptions[] = [
    ...PRESETS.map((preset) => ({
      label: `${preset.emoji} ${preset.name}`,
      type: 'checkbox' as const,
      checked: Boolean(reminders.enabled[preset.id]),
      click: () => toggleReminderPreset(preset.id),
    })),
    { type: 'separator' as const },
    { label: '⏰ 所有提醒设置…', click: showRemindersTab },
  ];

  const display: MenuItemConstructorOptions[] = [
    {
      label: '📐 桌宠大小',
      submenu: SIZES.map((scale) => ({
        label: `${Math.round(BASE_SIZE * scale)} px`,
        type: 'radio' as const,
        checked: Math.abs(settings.petScale - scale) < 0.01,
        click: () => updateSettings({ petScale: scale }),
      })),
    },
    {
      label: '📌 总在最前',
      type: 'checkbox',
      checked: settings.alwaysOnTop,
      click: () => updateSettings({ alwaysOnTop: !settings.alwaysOnTop }),
    },
    {
      label: '🖱️ 鼠标穿透（点不到她）',
      type: 'checkbox',
      checked: settings.clickThrough,
      click: () => updateSettings({ clickThrough: !settings.clickThrough }),
    },
    { label: '📍 回到屏幕右下角', click: resetPetPosition },
  ];

  return [
    ...info,
    { type: 'separator' },
    { label: '照顾', enabled: false },
    ...care,
    { type: 'separator' },
    { label: '作息与小屋', enabled: false },
    ...routine,
    {
      label: '⏰ 提醒',
      submenu: reminderItems,
    },
    { type: 'separator' },
    {
      label: '⚙️ 显示设置',
      submenu: display,
    },
    { type: 'separator' },
    {
      label: '退出鲸汐',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ];
}

function buildMenu(): Menu {
  return Menu.buildFromTemplate(buildMenuTemplate());
}

/** QA 用：把右键菜单结构导出成 JSON，便于核对分组与禁用状态 */
function dumpMenu(file: string): void {
  interface Out {
    label?: string;
    type?: string;
    enabled?: boolean;
    checked?: boolean;
    submenu?: Out[];
  }
  const simplify = (items: MenuItemConstructorOptions[]): Out[] =>
    items.map((item) => ({
      label: item.label,
      type: item.type,
      enabled: item.enabled,
      checked: item.checked,
      submenu: Array.isArray(item.submenu) ? simplify(item.submenu as MenuItemConstructorOptions[]) : undefined,
    }));
  mkdirSync(path.dirname(file), { recursive: true });
  writeJson(file, simplify(buildMenuTemplate()));
}

function toggleReminderPreset(id: string): void {
  reminders.enabled[id] = !reminders.enabled[id];
  writeJson(remindersPath, reminders);
  tray?.setContextMenu(buildMenu());
  dashboardWindow?.webContents.send('reminders:state', remindersSnapshot());
}

function showRemindersTab(): void {
  showDashboard('remind');
}

function resetPetPosition(): void {
  const workArea = screen.getPrimaryDisplay().workArea;
  const box = petWindowSize();
  settings.x = null;
  settings.y = null;
  writeJson(settingsPath, settings);
  petWindow?.setPosition(workArea.x + workArea.width - box.width - 48, workArea.y + workArea.height - box.height - 48);
}

function runInteraction(id: InteractionId): void {
  // 睡着时被戳：不换动作，只轻轻回一句，避免把她弄醒
  if (isSleeping(careState, Date.now())) {
    const line = id === 'pet-head' ? 'Zzz…（翻了个身，尾巴拍了拍你）' : '她睡着，先把吃的放在旁边吧。';
    petBubble(line);
    return;
  }
  const result = interact(careState, id);
  commitState(result.state);
  const stateId = id === 'pet-head' ? 'happy' : id === 'feed-krill' ? 'eat' : 'bath';
  playState(stateId, id === 'pet-head' ? 1200 : 2200);
  petBubble(result.message);
}

function runSleep(): void {
  const result = startSleep(careState, Date.now());
  commitState(result.state);
  petBubble(result.message);
  playState('sleep', 3000);
}

function runWake(): void {
  const result = wakeUp(careState, Date.now());
  commitState(result.state);
  petBubble(result.message);
}

function runDoctor(): void {
  const result = visitDoctor(careState, Date.now());
  commitState(result.state);
  petBubble(result.message);
  if (result.ok) playState(result.healthy ? 'notify' : 'sick', 2400);
  return;
}

function updateSettings(patch: Partial<Settings>): Settings {
  const scaleChanged = patch.petScale !== undefined && patch.petScale !== settings.petScale;
  settings = { ...settings, ...patch };
  writeJson(settingsPath, settings);
  if (petWindow) {
    petWindow.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
    applyPetHitTest();
    const box = petWindowSize();
    const bounds = petWindow.getBounds();
    // 换大小时以“底边中心”为锚点，桌宠脚底不会跟着窗口左上角跑掉
    const nextX = scaleChanged ? Math.round(bounds.x + (bounds.width - box.width) / 2) : bounds.x;
    const nextY = scaleChanged ? Math.round(bounds.y + (bounds.height - box.height)) : bounds.y;
    petWindow.setBounds({ x: nextX, y: nextY, width: box.width, height: box.height });
  }
  dashboardWindow?.webContents.send('settings:state', settings);
  return settings;
}

function createTray(): void {
  const iconPath = path.join(__dirname, 'assets/tray/tray-icon.png');
  const image = nativeImage.createFromPath(iconPath);
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 32, height: 32 }));
  tray.setToolTip('鲸汐桌宠');
  tray.setContextMenu(buildMenu());
  tray.on('double-click', () => showDashboard());
}

// ---------- 提醒 ----------
/** 从去重记录里取该预设最近一次触发的分钟起点，用来算「距离上次是否满 N 分钟」 */
function lastFireStamp(presetId: string): number {
  let last = 0;
  const prefix = `${presetId}:`;
  for (const key of Object.keys(reminders.fired)) {
    if (!key.startsWith(prefix)) continue;
    const stamp = Number(key.slice(prefix.length));
    if (Number.isFinite(stamp) && stamp > last) last = stamp;
  }
  return last;
}

function tickReminders(): void {
  const now = new Date();
  let dirty = false;
  const hits = currentSlotHits(now, (presetId) => Boolean(reminders.enabled[presetId]), lastFireStamp);
  for (const hit of hits) {
    const key = `${hit.preset.id}:${hit.stamp}`;
    if (reminders.fired[key]) continue;
    reminders.fired[key] = true;
    dirty = true;
    const index = Math.floor(Date.now() / 60000) % hit.preset.lines.length;
    const line = hit.preset.lines[index] ?? hit.preset.name;
    notify(`${hit.preset.emoji} ${hit.preset.name}`, line);
  }
  for (const custom of reminders.custom) {
    if (custom.notified || custom.dueAt > Date.now()) continue;
    custom.notified = true;
    dirty = true;
    notify('⏰ 提醒', custom.text);
  }
  // 只保留最近两天的去重记录，避免文件无限增长
  const cutoff = Date.now() - 2 * 86_400_000;
  for (const key of Object.keys(reminders.fired)) {
    const stamp = Number(key.split(':').pop());
    if (Number.isFinite(stamp) && stamp < cutoff) {
      delete reminders.fired[key];
      dirty = true;
    }
  }
  const keptCustom = reminders.custom.filter((item) => item.dueAt > Date.now() - 86_400_000);
  if (keptCustom.length !== reminders.custom.length) {
    reminders.custom = keptCustom;
    dirty = true;
  }
  // 没有新提醒就完全不碰磁盘
  if (dirty) writeJson(remindersPath, reminders);
}

function notify(title: string, body: string): void {
  if (Notification.isSupported()) new Notification({ title, body, silent: false }).show();
  // 睡着时只弹气泡和系统通知，不切动作、不打断睡姿
  if (!sleeping()) playState('notify', 2400);
  petBubble(body);
  dashboardWindow?.webContents.send('reminders:state', remindersSnapshot());
}

function remindersSnapshot(): unknown {
  return {
    presets: PRESETS.map((preset) => ({
      id: preset.id,
      name: preset.name,
      emoji: preset.emoji,
      enabled: Boolean(reminders.enabled[preset.id]),
      detail: preset.every
        ? `每 ${preset.every.everyMinutes} 分钟，${preset.every.startHour}:00–${preset.every.endHour}:00`
        : (preset.slots ?? []).map((slot) => `${String(slot.hour).padStart(2, '0')}:${String(slot.minute).padStart(2, '0')}`).join(' / '),
    })),
    custom: reminders.custom.filter((item) => !item.notified),
  };
}

// ---------- 结算 ----------
/**
 * 连续结算里每 30 秒都在动的五个数值：只有界面上显示的整数变了才需要刷新界面。
 * 界面统一 Math.round，所以这条比较不会因为小数抖动反复触发。
 */
function vitalsKey(state: CareState): string {
  return [state.satiety, state.mood, state.cleanliness, state.energy, state.health].map((value) => Math.round(value)).join(',');
}

/**
 * 除五维零头与计时器以外的状态指纹。
 * 任何一项变了都说明「发生了事件」（打工结算完、生病、跨天重置、换形态……），必须立刻落盘 + 广播。
 */
function eventKey(state: CareState): string {
  const {
    lastSettledAt: _cursor,
    illnessHours: _illnessHours,
    lowSatietyHours: _lowSatiety,
    lowEnergyHours: _lowEnergy,
    satiety: _satiety,
    mood: _mood,
    cleanliness: _cleanliness,
    energy: _energy,
    health: _health,
    ...rest
  } = state;
  return JSON.stringify(rest);
}

function settleTick(): void {
  const beforeEvents = eventKey(careState);
  const beforeVitals = vitalsKey(careState);
  const beforeSleeping = sleeping();

  // 关键：每 30 秒的零头必须留在内存里。以前「看起来没变化就把结果丢掉、只把游标推到 now」，
  // 单跳损耗小于显示精度，被四舍五入吃掉，等于常驻时五个数值全程不动。
  careState = settle(careState, Date.now());

  if (eventKey(careState) !== beforeEvents || sleeping() !== beforeSleeping) {
    commitState(careState); // 打工完成 / 生病 / 跨天 / 睡着或醒来的那一下：立刻落盘 + 广播
    return;
  }
  if (vitalsKey(careState) !== beforeVitals) broadcast();

  // 只有零头在动时不写盘：最多每分钟落一次存档，崩溃后重开按 lastSettledAt 补算，不会丢值
  if (Date.now() - lastPersistAt >= PERSIST_INTERVAL_MS) {
    lastPersistAt = Date.now();
    writeJson(carePath, careState);
  }
}

// ---------- IPC ----------
ipcMain.handle('settings:get', () => settings);
ipcMain.handle('settings:update', (_event, patch: Partial<Settings>) => updateSettings(patch));
ipcMain.handle('care:get', () => ({ care: careState, sleeping: sleeping() }));
ipcMain.handle('care:action', (_event, action: { type: string; id?: string; score?: number }) => {
  switch (action.type) {
    case 'interact':
      runInteraction(action.id as InteractionId);
      return { ok: true };
    case 'use': {
      const result = useItem(careState, action.id ?? '');
      applyAndPush(result);
      return { ok: result.ok };
    }
    case 'buy': {
      const result = buyItem(careState, action.id ?? '');
      applyAndPush({ state: result.state, message: result.message });
      return { ok: result.ok };
    }
    case 'buy-cosmetic': {
      const result = buyCosmetic(careState, action.id ?? '');
      applyAndPush({ state: result.state, message: result.message });
      return { ok: result.ok };
    }
    case 'wear': {
      const id = action.id ?? null;
      if (id && !careState.ownedCosmetics.includes(id)) {
        return { ok: false, message: '衣柜里还没有这件，先去商店看看。' };
      }
      commitState({ ...careState, wearing: id });
      return { ok: true };
    }
    case 'job': {
      const spec = [...JOBS, ...LESSONS].find((item) => item.id === action.id);
      if (!spec) return { ok: false, message: '没有这份工。' };
      const result = startJob(careState, spec);
      applyAndPush(result);
      return { ok: result.ok };
    }
    case 'sleep': {
      const result = startSleep(careState, Date.now());
      commitState(result.state);
      if (result.ok) playState('sleep', 2500);
      return { ok: result.ok, message: result.message };
    }
    case 'wake': {
      const result = wakeUp(careState, Date.now());
      commitState(result.state);
      if (result.ok) petBubble(result.message);
      return { ok: result.ok, message: result.message };
    }
    case 'doctor': {
      const result = visitDoctor(careState, Date.now());
      commitState(result.state);
      if (result.message) petBubble(result.message);
      if (result.ok) playState(result.healthy ? 'notify' : 'sick', 2400);
      return { ok: result.ok, message: result.message, diagnosis: result.diagnosis ?? null, fee: result.fee };
    }
    case 'hospital': {
      const result = hospitalize(careState, Date.now());
      commitState(result.state);
      if (result.message) petBubble(result.message);
      return { ok: result.ok, message: result.message };
    }
    case 'claim': {
      const result = claimTask(careState, action.id ?? '');
      applyAndPush({ state: result.state, message: result.message });
      return { ok: result.ok };
    }
    case 'game': {
      const result = finishGame(careState, action.score ?? 0);
      applyAndPush({ state: result.state, message: result.message });
      return { ok: result.ok, coins: result.coins };
    }
    case 'reset': {
      commitState(createState());
      return { ok: true };
    }
    default:
      return { ok: false, message: '未知操作。' };
  }
});
ipcMain.handle('reminders:get', () => remindersSnapshot());
ipcMain.handle('reminders:toggle', (_event, id: string) => {
  reminders.enabled[id] = !reminders.enabled[id];
  writeJson(remindersPath, reminders);
  // 托盘菜单里的勾选状态跟着一起刷，别让两处显示不一致
  tray?.setContextMenu(buildMenu());
  return remindersSnapshot();
});
ipcMain.handle('reminders:add', (_event, input: { text: string; minutes: number }) => {
  const text = String(input.text ?? '').slice(0, 60);
  if (!text) return remindersSnapshot();
  reminders.custom.push({
    id: `${Date.now()}`,
    text,
    dueAt: Date.now() + Math.max(1, Math.min(1440, input.minutes)) * 60_000,
    notified: false,
  });
  writeJson(remindersPath, reminders);
  return remindersSnapshot();
});
ipcMain.handle('reminders:remove', (_event, id: string) => {
  reminders.custom = reminders.custom.filter((item) => item.id !== id);
  writeJson(remindersPath, reminders);
  return remindersSnapshot();
});
ipcMain.on('pet:drag-start', (_event, point: { x: number; y: number }) => {
  if (!petWindow) return;
  const pos = petWindow.getPosition();
  dragOrigin = { cursorX: point.x, cursorY: point.y, winX: pos[0] ?? 0, winY: pos[1] ?? 0 };
});
ipcMain.on('pet:drag-move', (_event, point: { x: number; y: number }) => {
  if (!petWindow || !dragOrigin) return;
  petWindow.setPosition(
    Math.round(dragOrigin.winX + point.x - dragOrigin.cursorX),
    Math.round(dragOrigin.winY + point.y - dragOrigin.cursorY),
  );
});
ipcMain.on('pet:drag-end', () => {
  dragOrigin = null;
});
// 桌宠窗口整块透明，只有立绘像素该接住鼠标。渲染进程把命中图报上来，这里轮询光标位置决定穿透：
// 不用 setIgnoreMouseEvents(forward: true) —— 实测 Windows 上一旦进入穿透就收不到转发来的
// mousemove，窗口会永久点不动。
ipcMain.on('pet:mask', (_event, mask: PetHitMask | null) => {
  petHitMask = mask && mask.bits && mask.rect.width > 0 ? mask : null;
  applyPetHitTest();
});

/** 按当前光标位置更新桌宠窗口的鼠标穿透状态，只在状态真的变了时才调系统接口 */
function applyPetHitTest(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (settings.clickThrough) {
    if (!petIgnoring) {
      petIgnoring = true;
      petWindow.setIgnoreMouseEvents(true, { forward: true });
      logLine('hit', 'passthrough（全局穿透）');
    }
    return;
  }
  let hit = !petHitMask; // 命中图没到之前维持整窗可点的老行为
  if (petHitMask) {
    const point = screen.getCursorScreenPoint();
    const bounds = petWindow.getBounds();
    const { left, top, width, height } = petHitMask.rect;
    const localX = point.x - bounds.x - left;
    const localY = point.y - bounds.y - top;
    if (localX >= 0 && localY >= 0 && localX < width && localY < height) {
      const res = petHitMask.res;
      const mx = Math.min(res - 1, Math.floor((localX / width) * res));
      const my = Math.min(res - 1, Math.floor((localY / height) * res));
      hit = petHitMask.bits[my * res + mx] === 1;
    }
  }
  const ignore = !hit;
  if (ignore === petIgnoring) return;
  petIgnoring = ignore;
  petWindow.setIgnoreMouseEvents(ignore, { forward: true });
  logLine('hit', ignore ? 'passthrough' : 'interactive');
}
ipcMain.on('pet:context-menu', () => {
  buildMenu().popup({ window: petWindow ?? undefined });
});
ipcMain.on('dashboard:close', () => {
  dashboardWindow?.setAlwaysOnTop(false);
  dashboardWindow?.hide();
});
ipcMain.on('dashboard:open', () => showDashboard());
ipcMain.on('app:quit', () => {
  quitting = true;
  app.quit();
});

let dragOrigin: { cursorX: number; cursorY: number; winX: number; winY: number } | null = null;

async function captureForQa(dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
  const shot = async (win: BrowserWindow | null, name: string): Promise<void> => {
    if (!win) return;
    let image = await win.webContents.capturePage();
    for (let attempt = 0; attempt < 5 && image.isEmpty(); attempt += 1) {
      win.showInactive();
      await wait(400);
      image = await win.webContents.capturePage();
    }
    writeFileSync(path.join(dir, name), image.toPNG());
    logLine('qa', `${name} ${image.getSize().width}x${image.getSize().height} empty=${image.isEmpty()}`);
  };
  await wait(3600);
  await shot(petWindow, 'pet-window.png');

  if (petWindow) {
    const perf = await petWindow.webContents
      .executeJavaScript(
        `new Promise((resolve) => {
      const deltas = [];
      let last = performance.now();
      let count = 0;
      const node = document.getElementById('pet-container');
      let mx = 0;
      const hover = setInterval(() => {
        mx = (mx + 7) % 100;
        node.dispatchEvent(new MouseEvent('mousemove', { screenX: 1800 + mx, screenY: 900 + mx, bubbles: true }));
      }, 16);
      const loop = (now) => {
        deltas.push(now - last);
        last = now;
        count += 1;
        if (count < 180) requestAnimationFrame(loop);
        else {
          clearInterval(hover);
          const sorted = [...deltas].sort((a, b) => a - b);
          resolve({
            frames: deltas.length,
            avg: Number((deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(2)),
            p95: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(2)),
            max: Number(Math.max(...deltas).toFixed(2)),
            jank: deltas.filter((d) => d > 34).length,
          });
        }
      };
      requestAnimationFrame(loop);
    })`,
      )
      .catch((error) => ({ error: String(error) }));
    logLine('qa', `perf ${JSON.stringify(perf)}`);
  }

  // 真实悬停采样：外部脚本把光标移到窗口上时，连续抓帧看有没有瞬间空白/发黑
  if (petWindow && process.env.JINGXI_HOVER === '1') {
    const ratios: number[] = [];
    for (let i = 0; i < 26; i += 1) {
      const image = await petWindow.webContents.capturePage();
      const bitmap = image.toBitmap();
      let opaque = 0;
      const pixelCount = bitmap.length / 4;
      for (let p = 3; p < bitmap.length; p += 4) if (bitmap[p]! > 12) opaque += 1;
      ratios.push(Math.round((opaque / pixelCount) * 1000) / 10);
      if (i === 12) await wait(200);
      await wait(90);
    }
    const min = Math.min(...ratios);
    const max = Math.max(...ratios);
    logLine('qa', `hover-coverage min=${min} max=${max} drop=${(max - min).toFixed(1)} series=${ratios.join(',')}`);
  }

  if (process.env.JINGXI_SLEEP === '1') {
    await wait(1200);
    await shot(petWindow, 'pet-sleep.png');
  }

  // 模拟点击：走一遍 点击 → 开心帧 + 气泡 的完整链路
  if (petWindow) {
    await petWindow.webContents
      .executeJavaScript(
        `(() => { const node = document.getElementById('pet-container');
        node.dispatchEvent(new PointerEvent('pointerdown', { button: 0, screenX: 80, screenY: 80, bubbles: true }));
        node.dispatchEvent(new PointerEvent('pointerup', { button: 0, screenX: 80, screenY: 80, bubbles: true }));
        return true; })()`,
      )
      .catch((error) => logLine('qa', `click-failed ${error}`));
    await wait(260);
    await shot(petWindow, 'pet-happy.png');
    await wait(1600);
  }

  // 戴上装扮，检验桌宠本体叠加（先买下，走合法链路，不能绕过衣柜校验）
  if (petWindow) {
    await petWindow.webContents
      .executeJavaScript("window.jingxi.care.action({ type: 'buy-cosmetic', id: 'coral-tie' })")
      .catch(() => undefined);
    await petWindow.webContents.executeJavaScript("window.jingxi.care.action({ type: 'wear', id: 'coral-tie' })").catch(() => undefined);
    await wait(600);
    await shot(petWindow, 'pet-wear.png');
    await petWindow.webContents.executeJavaScript("window.jingxi.care.action({ type: 'wear', id: null })").catch(() => undefined);
    await wait(300);
  }

  showDashboard();
  await wait(1200);
  await shot(dashboardWindow, 'dashboard-care.png');
  if (dashboardWindow) {
    dashboardWindow.webContents
      .executeJavaScript('window.__jingxiCare ? window.__jingxiCare() : null')
      .then((value) => logLine('qa', `care=${JSON.stringify(value)}`))
      .catch((error) => logLine('qa', String(error)));
    dashboardWindow.webContents.executeJavaScript("document.querySelector('.tab[data-tab=shop]').click(); 1").catch(() => undefined);
    await wait(700);
    await shot(dashboardWindow, 'dashboard-shop.png');
    dashboardWindow.webContents.executeJavaScript("document.querySelector('.tab[data-tab=tasks]').click(); 1").catch(() => undefined);
    await wait(700);
    await shot(dashboardWindow, 'dashboard-task.png');
    dashboardWindow.webContents.executeJavaScript("document.querySelector('.tab[data-tab=remind]').click(); 1").catch(() => undefined);
    await wait(700);
    await shot(dashboardWindow, 'dashboard-remind.png');
  }
  quitting = true;
  app.quit();
}

// ---------- 启动 ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    petWindow?.show();
    petWindow?.focus();
  });
  app.whenReady().then(() => {
    // settle 里已经包含跨天见面礼，不用再单独调一次
    careState = settle(careState, Date.now());
    writeJson(carePath, careState);
    createPetWindow();
    createTray();
    settleTick();
    setInterval(settleTick, 30_000);
    setInterval(tickReminders, 20_000);
    // 桌宠只在光标压到立绘上时才接鼠标，靠轮询系统光标实现
    petHitTimer = setInterval(applyPetHitTest, PET_HIT_INTERVAL_MS);
    tickReminders();
    app.on('activate', () => petWindow?.show());
    if (process.env.JINGXI_MENU_DUMP) dumpMenu(process.env.JINGXI_MENU_DUMP);
    if (process.env.JINGXI_CAPTURE) void captureForQa(process.env.JINGXI_CAPTURE);
  });
  app.on('before-quit', () => {
    quitting = true;
    if (petHitTimer) {
      clearInterval(petHitTimer);
      petHitTimer = null;
    }
    persistAll();
  });
  app.on('window-all-closed', () => {
    // 托盘常驻，不退出
  });
}
