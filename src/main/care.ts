/**
 * 鲸汐的照料引擎：五维数值、成长、疾病、经济与养成规则。
 *
 * 这一层刻意保持纯函数、零 DOM、零 IPC，所有规则都能在单测里直接验证；
 * 存档由 store.ts 负责，界面由 index.ts 负责。
 * 规则来源：产品设计文档第 4 章（状态与成长）、第 6 章（经济与养成）。
 */

export type Illness = 'none' | 'cold' | 'stomach' | 'weak';
export type ActivityKind = 'idle' | 'work' | 'study';

export interface Activity {
  kind: ActivityKind;
  id: string;
  label: string;
  startedAt: number;
  endsAt: number;
  rewardCoins: number;
  rewardExp: number;
  energyCost: number;
}

export interface DailyTasks {
  date: string;
  progress: Record<string, number>;
  claimed: string[];
}

export interface CareStats {
  totalInteractions: number;
  totalFeeds: number;
  totalBaths: number;
  totalWorkMinutes: number;
  totalStudyMinutes: number;
  gamesPlayed: number;
  bestScore: number;
}

export type GrowthStage = 'loli' | 'girl' | 'lady';

export interface GrowthInfo {
  stage: GrowthStage;
  /** 形态名，用于称呼 */
  name: string;
  /** 形态分类标签 */
  label: string;
  emoji: string;
  minLevel: number;
  maxLevel: number;
  blurb: string;
  perks: string;
  /** 清醒时精力消耗倍率 */
  energyFactor: number;
  /** 打工金币倍率 */
  coinFactor: number;
  /** 亲密度获取倍率 */
  intimacyFactor: number;
}

/**
 * 三段成长：等级决定形态。
 * 1–9 级萝莉（小汐），10–19 级少女（鲸汐），20–30 级御姐（汐姐）。
 * 形态只改外观与几条数值倍率，不倒退：等级只增不减，所以形态也只会往前长。
 */
export const GROWTH: GrowthInfo[] = [
  {
    stage: 'loli',
    name: '小汐',
    label: '萝莉',
    emoji: '🐳',
    minLevel: 1,
    maxLevel: 9,
    blurb: '身量还没长开，鲸尾短短的，做什么都透着一股认真劲儿。',
    perks: '精力消耗 ×1.15（小孩熬不住），亲密度获取 ×1.15（更容易哄开心）',
    energyFactor: 1.15,
    coinFactor: 1,
    intimacyFactor: 1.15,
  },
  {
    stage: 'girl',
    name: '鲸汐',
    label: '少女',
    emoji: '🌊',
    minLevel: 10,
    maxLevel: 19,
    blurb: '能自己去打工上课，会照顾自己，也会照顾你。',
    perks: '各项数值都是基准值',
    energyFactor: 1,
    coinFactor: 1,
    intimacyFactor: 1,
  },
  {
    stage: 'lady',
    name: '汐姐',
    label: '御姐',
    emoji: '💠',
    minLevel: 20,
    maxLevel: 30,
    blurb: '长发垂到腰，长风衣一披，说话慢半拍但句句算数。',
    perks: '打工金币 ×1.2（业务熟练），精力消耗 ×0.9（稳得住），亲密度获取 ×0.9（不好糊弄）',
    energyFactor: 0.9,
    coinFactor: 1.2,
    intimacyFactor: 0.9,
  },
];

export function growthOf(level: number): GrowthInfo {
  return GROWTH.find((entry) => level >= entry.minLevel && level <= entry.maxLevel) ?? GROWTH[GROWTH.length - 1]!;
}

export function growthIndexOf(stage: GrowthStage): number {
  return Math.max(
    0,
    GROWTH.findIndex((entry) => entry.stage === stage),
  );
}

export interface CareState {
  v: 4;
  createdAt: number;
  lastSettledAt: number;
  satiety: number;
  mood: number;
  cleanliness: number;
  energy: number;
  health: number;
  level: number;
  exp: number;
  coins: number;
  intimacy: number;
  illness: Illness;
  /** 病情严重度 1~3，0 表示没病 */
  illnessSeverity: number;
  /** 本次生病累计小时数，用于病情恶化和自愈判定 */
  illnessHours: number;
  /** 是否已经看过医生拿到诊断 */
  diagnosed: boolean;
  /** 医生开的处方（道具 id） */
  prescription: string | null;
  illnessSince: number;
  /** auto = 按作息自动睡；manual = 用户让她去睡 */
  sleepMode: 'auto' | 'manual';
  /** 手动叫醒后，到这个时间点前不会再自动睡 */
  awakeUntil: number;
  doctorVisits: number;
  curedCount: number;
  /** 上次记录的成长形态，用于“刚长大”只庆祝一次 */
  growthSeen: GrowthStage;
  lowSatietyHours: number;
  lowEnergyHours: number;
  lastIntimacyDate: string;
  todayIntimacy: number;
  /** 今日直接照顾次数（摸头/喂食/洗澡），每天重置 */
  todayInteractions: number;
  lastLoginDate: string;
  lastBonusWeek: string;
  inventory: Record<string, number>;
  ownedCosmetics: string[];
  wearing: string | null;
  tasks: DailyTasks;
  activity: Activity | null;
  stats: CareStats;
  diary: string[];
}

export interface ItemSpec {
  id: string;
  name: string;
  emoji: string;
  price: number;
  desc: string;
  /** 使用后数值变化 */
  effect: Partial<Pick<CareState, 'satiety' | 'mood' | 'cleanliness' | 'energy' | 'health'>>;
  exp: number;
  cures?: Illness;
  /** 计入的任务键 */
  taskKey?: string;
}

export interface JobSpec {
  id: string;
  name: string;
  emoji: string;
  minutes: number;
  coins: number;
  exp: number;
  energyCost: number;
  desc: string;
}

export interface TaskSpec {
  id: string;
  name: string;
  emoji: string;
  target: number;
  key: string;
  coins: number;
  exp: number;
}

export const INITIAL = {
  satiety: 80,
  mood: 85,
  cleanliness: 90,
  energy: 100,
  health: 90,
  coins: 100,
} as const;

export const MAX_LEVEL = 30;
export const DAILY_INTIMACY_CAP = 60;
/** 睡觉的精力回满线：睡到 100 才自动醒，不再中途停在 92 */
export const SLEEP_FULL_ENERGY = 100;

export const ITEMS: ItemSpec[] = [
  {
    id: 'krill',
    name: '磷虾饼干',
    emoji: '🍤',
    price: 12,
    desc: '饱食 +22，最日常的一口',
    effect: { satiety: 22, cleanliness: -2, mood: 3 },
    exp: 8,
    taskKey: 'feed',
  },
  {
    id: 'soap',
    name: '贝壳皂',
    emoji: '🫧',
    price: 15,
    desc: '清洁 +35，泡泡是海的味道',
    effect: { cleanliness: 35, mood: 4 },
    exp: 12,
    taskKey: 'bath',
  },
  {
    id: 'tonic',
    name: '深海营养剂',
    emoji: '🧪',
    price: 30,
    desc: '饱食 +30、健康 +6，病中也能吃',
    effect: { satiety: 30, health: 6 },
    exp: 10,
    taskKey: 'feed',
  },
  {
    id: 'candy',
    name: '活力糖',
    emoji: '🍬',
    price: 20,
    desc: '精力 +20，熬夜赶工前含一颗',
    effect: { energy: 20, mood: 2 },
    exp: 5,
  },
  {
    id: 'cold-med',
    name: '感冒药',
    emoji: '💊',
    price: 25,
    desc: '对症治疗感冒，健康 +10',
    effect: { health: 10 },
    exp: 3,
    cures: 'cold',
  },
  {
    id: 'stomach-med',
    name: '肠胃药',
    emoji: '💊',
    price: 25,
    desc: '对症治疗肠胃不适，饱食 +10',
    effect: { satiety: 10 },
    exp: 3,
    cures: 'stomach',
  },
  {
    id: 'energy-med',
    name: '复元散',
    emoji: '💊',
    price: 25,
    desc: '对症治疗虚弱，精力 +15',
    effect: { energy: 15 },
    exp: 3,
    cures: 'weak',
  },
];

export interface CosmeticSpec {
  id: string;
  name: string;
  emoji: string;
  price: number;
  desc: string;
}

export const COSMETICS: CosmeticSpec[] = [
  { id: 'coral-tie', name: '珊瑚发绳', emoji: '🎀', price: 90, desc: '暖色小发绳，衬她蓝色的鳍耳' },
  { id: 'salt-scarf', name: '海盐围巾', emoji: '🧣', price: 120, desc: '海雾里也不冷的软围巾' },
  { id: 'bubble-halo', name: '泡泡光环', emoji: '💫', price: 200, desc: '头顶浮一圈小泡泡，走动时会晃' },
  { id: 'star-clip', name: '星光发夹', emoji: '⭐', price: 260, desc: '据说含着一小片深海星光' },
];

export const JOBS: JobSpec[] = [
  {
    id: 'shell-sort',
    name: '整理贝壳',
    emoji: '🐚',
    minutes: 30,
    coins: 18,
    exp: 2,
    energyCost: 6,
    desc: '半小时换 18 贝壳币',
  },
  {
    id: 'deep-courier',
    name: '深海信使',
    emoji: '📮',
    minutes: 60,
    coins: 40,
    exp: 4,
    energyCost: 12,
    desc: '一小时换 40 贝壳币',
  },
];

export const LESSONS: JobSpec[] = [
  {
    id: 'tide-song',
    name: '潮汐歌谣',
    emoji: '🎵',
    minutes: 30,
    coins: 0,
    exp: 12,
    energyCost: 8,
    desc: '半小时 12 经验',
  },
  {
    id: 'star-chart',
    name: '星图课',
    emoji: '🌌',
    minutes: 60,
    coins: 0,
    exp: 28,
    energyCost: 14,
    desc: '一小时 28 经验',
  },
];

export const TASKS: TaskSpec[] = [
  { id: 'pet3', name: '摸摸头 3 次', emoji: '💗', target: 3, key: 'pet', coins: 0, exp: 10 },
  { id: 'feed2', name: '投喂 2 次', emoji: '🍤', target: 2, key: 'feed', coins: 15, exp: 0 },
  { id: 'bath1', name: '洗个澡 1 次', emoji: '🫧', target: 1, key: 'bath', coins: 0, exp: 8 },
  { id: 'game1', name: '玩一局泡泡', emoji: '🫧', target: 1, key: 'game', coins: 10, exp: 0 },
  { id: 'work1', name: '打工 1 次', emoji: '🐚', target: 1, key: 'work', coins: 20, exp: 0 },
];

export function localDateKey(time: number): string {
  const date = new Date(time);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function weekKey(time: number): string {
  const date = new Date(time);
  const first = new Date(date.getFullYear(), 0, 1);
  const days = Math.floor((date.getTime() - first.getTime()) / 86_400_000);
  return `${date.getFullYear()}-W${Math.floor(days / 7) + 1}`;
}

export function isSleepHour(hour: number): boolean {
  return hour >= 23 || hour < 8;
}

export function expToNext(level: number): number {
  return 100 + 60 * (level - 1);
}

export const STAGES: Array<{ min: number; label: string; emoji: string }> = [
  { min: 900, label: '羁绊', emoji: '💞' },
  { min: 600, label: '信赖', emoji: '💙' },
  { min: 300, label: '亲近', emoji: '🫧' },
  { min: 100, label: '熟悉', emoji: '🌟' },
  { min: 0, label: '初识', emoji: '🌊' },
];

export function stageOf(intimacy: number): { label: string; emoji: string } {
  const stage = STAGES.find((entry) => intimacy >= entry.min) ?? STAGES[STAGES.length - 1]!;
  return { label: stage.label, emoji: stage.emoji };
}

/**
 * 五维统一裁到 0–100。
 * 这里必须保留 4 位小数：结算每 30 秒推进一次，单跳损耗只有千分之几（饱食 4/h → 0.033/跳），
 * 按 1 位小数取整会把每一跳的零头四舍五入掉，常驻时五个数值就再也不动了。
 * 界面显示统一自己取整，存档里的长小数没有副作用。
 */
function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10000) / 10000));
}

/** 病情档案：名字、对应药、不同严重度下的症状描述（未诊断时只给症状，不给病名） */
export const ILLNESS_INFO: Record<
  Exclude<Illness, 'none'>,
  { name: string; emoji: string; med: string; symptoms: [string, string, string]; advice: string }
> = {
  cold: {
    name: '感冒',
    emoji: '🤧',
    med: 'cold-med',
    symptoms: ['鼻子有点堵，偶尔打两个喷嚏。', '发冷、鼻塞，说话带鼻音。', '有点低烧，缩在椅子上发抖。'],
    advice: '多睡一觉，按时吃药，别再吹冷风。',
  },
  stomach: {
    name: '肠胃不适',
    emoji: '🤢',
    med: 'stomach-med',
    symptoms: ['肚子偶尔咕咕叫两声。', '肚子一阵一阵闷痛，不太想吃东西。', '绞痛得直不起腰，只能蜷着。'],
    advice: '先吃点温和的东西，别再空腹硬撑。',
  },
  weak: {
    name: '虚弱',
    emoji: '💤',
    med: 'energy-med',
    symptoms: ['没什么力气，动作慢半拍。', '站一会儿就腿软，说话也轻。', '眼前发黑，只想躺着不动。'],
    advice: '把精力补回来，别熬夜，多睡几小时。',
  },
};

export const SEVERITY_LABEL = ['', '轻微', '明显', '严重'];

export function symptomText(state: CareState): string {
  if (state.illness === 'none') return '';
  const info = ILLNESS_INFO[state.illness];
  const index = Math.max(1, Math.min(3, state.illnessSeverity || 1)) - 1;
  return info.symptoms[index] ?? info.symptoms[0];
}

export function illnessName(state: CareState): string {
  return state.illness === 'none' ? '' : ILLNESS_INFO[state.illness].name;
}

/** 当前是不是在睡觉：手动睡到精力回满，否则按 23:00–08:00，且手动叫醒后 3 小时内不再自动睡 */
export function isSleeping(state: CareState, now = Date.now()): boolean {
  if (state.sleepMode === 'manual') return state.energy < SLEEP_FULL_ENERGY;
  return isSleepHour(new Date(now).getHours()) && now >= state.awakeUntil;
}

/** 老存档（v2/v3）逐层补齐：标量补默认值，嵌套结构整块重建，避免界面读到 undefined */
export function migrateState(raw: Partial<CareState> | null): CareState {
  const base = createState();
  if (!raw) return base;
  const merged = { ...base, ...raw } as CareState;
  const patch = merged as unknown as Record<string, unknown>;
  merged.v = 4;

  const tasks = (raw.tasks ?? {}) as Partial<CareState['tasks']>;
  merged.tasks = {
    date: typeof tasks.date === 'string' ? tasks.date : base.tasks.date,
    progress: tasks.progress && typeof tasks.progress === 'object' ? { ...tasks.progress } : {},
    claimed: Array.isArray(tasks.claimed) ? [...tasks.claimed] : [],
  };
  merged.stats = { ...base.stats, ...(raw.stats ?? {}) };
  merged.inventory = raw.inventory && typeof raw.inventory === 'object' ? { ...raw.inventory } : { ...base.inventory };
  merged.ownedCosmetics = Array.isArray(raw.ownedCosmetics) ? [...raw.ownedCosmetics] : [];
  merged.diary = Array.isArray(raw.diary) ? [...raw.diary] : [...base.diary];

  const activity = raw.activity as CareState['activity'];
  merged.activity =
    activity && typeof activity === 'object' && typeof activity.startedAt === 'number' && typeof activity.endsAt === 'number'
      ? { ...activity }
      : null;

  const numericFields: Array<keyof CareState> = [
    'createdAt',
    'lastSettledAt',
    'satiety',
    'mood',
    'cleanliness',
    'energy',
    'health',
    'level',
    'exp',
    'coins',
    'intimacy',
    'illnessSeverity',
    'illnessHours',
    'illnessSince',
    'awakeUntil',
    'doctorVisits',
    'curedCount',
    'lowSatietyHours',
    'lowEnergyHours',
    'todayIntimacy',
    'todayInteractions',
  ];
  for (const field of numericFields) {
    if (!Number.isFinite(merged[field] as number)) patch[field] = base[field];
  }
  for (const field of ['lastIntimacyDate', 'lastLoginDate', 'lastBonusWeek'] as const) {
    if (typeof merged[field] !== 'string' || !merged[field]) patch[field] = base[field];
  }

  merged.level = Math.min(MAX_LEVEL, Math.max(1, Math.round(merged.level)));
  if (merged.illness !== 'none' && merged.illness !== 'cold' && merged.illness !== 'stomach' && merged.illness !== 'weak') {
    merged.illness = 'none';
  }
  if (!merged.illnessSeverity) merged.illnessSeverity = merged.illness === 'none' ? 0 : 1;
  if (typeof merged.diagnosed !== 'boolean') merged.diagnosed = false;
  if (merged.prescription === undefined) merged.prescription = null;
  if (merged.sleepMode !== 'manual') merged.sleepMode = 'auto';
  // 老存档没有形态记录：按当前等级直接认账，不补庆祝，避免一登录就弹“长大了”
  if (!raw.growthSeen) merged.growthSeen = growthOf(merged.level).stage;
  return merged;
}

function clone(state: CareState): CareState {
  return {
    ...state,
    inventory: { ...state.inventory },
    ownedCosmetics: [...state.ownedCosmetics],
    tasks: { ...state.tasks, progress: { ...state.tasks.progress }, claimed: [...state.tasks.claimed] },
    stats: { ...state.stats },
    activity: state.activity ? { ...state.activity } : null,
    diary: [...state.diary],
  };
}

function pushDiary(state: CareState, now: number, text: string): void {
  const stamp = new Date(now);
  const hh = String(stamp.getHours()).padStart(2, '0');
  const mm = String(stamp.getMinutes()).padStart(2, '0');
  state.diary.push(`${hh}:${mm} ${text}`);
  if (state.diary.length > 30) state.diary.splice(0, state.diary.length - 30);
}

export function createState(now = Date.now()): CareState {
  const today = localDateKey(now);
  return {
    v: 4,
    createdAt: now,
    lastSettledAt: now,
    satiety: INITIAL.satiety,
    mood: INITIAL.mood,
    cleanliness: INITIAL.cleanliness,
    energy: INITIAL.energy,
    health: INITIAL.health,
    level: 1,
    exp: 0,
    coins: INITIAL.coins,
    intimacy: 0,
    illness: 'none',
    illnessSeverity: 0,
    illnessHours: 0,
    diagnosed: false,
    prescription: null,
    illnessSince: 0,
    sleepMode: 'auto',
    awakeUntil: 0,
    doctorVisits: 0,
    curedCount: 0,
    growthSeen: 'loli',
    lowSatietyHours: 0,
    lowEnergyHours: 0,
    lastIntimacyDate: today,
    todayIntimacy: 0,
    todayInteractions: 0,
    lastLoginDate: today,
    lastBonusWeek: weekKey(now),
    inventory: { krill: 2, soap: 1 },
    ownedCosmetics: [],
    wearing: null,
    tasks: { date: today, progress: {}, claimed: [] },
    activity: null,
    stats: {
      totalInteractions: 0,
      totalFeeds: 0,
      totalBaths: 0,
      totalWorkMinutes: 0,
      totalStudyMinutes: 0,
      gamesPlayed: 0,
      bestScore: 0,
    },
    diary: ['潮声里醒过来，先熟悉一下这间小屋。'],
  };
}

export function addExp(state: CareState, amount: number): { state: CareState; gained: number } {
  const next = clone(state);
  let gained = 0;
  if (next.level >= MAX_LEVEL) {
    next.exp = 0;
    return { state: next, gained };
  }
  next.exp += amount;
  while (next.level < MAX_LEVEL && next.exp >= expToNext(next.level)) {
    next.exp -= expToNext(next.level);
    next.level += 1;
    gained += 1;
  }
  if (next.level >= MAX_LEVEL) next.exp = 0;
  return { state: next, gained };
}

export function addIntimacy(state: CareState, amount: number, now = Date.now()): number {
  const today = localDateKey(now);
  if (state.lastIntimacyDate !== today) {
    state.lastIntimacyDate = today;
    state.todayIntimacy = 0;
  }
  const room = Math.max(0, DAILY_INTIMACY_CAP - state.todayIntimacy);
  const scaled = Math.max(0, Math.round(amount * growthOf(state.level).intimacyFactor));
  const granted = Math.min(scaled, room);
  state.intimacy += granted;
  state.todayIntimacy += granted;
  return granted;
}

/**
 * 等级跨过形态阈值时，补一条成长日记并返回“刚长成的形态”，只触发一次。
 * 返回 null 表示没有变化（或已经记录过）。
 */
export function checkGrowth(input: CareState, now = Date.now()): { state: CareState; grown: GrowthInfo | null } {
  const info = growthOf(input.level);
  if (input.growthSeen === info.stage) return { state: input, grown: null };
  const next = clone(input);
  next.growthSeen = info.stage;
  next.coins += 60;
  pushDiary(next, now, `我长成${info.label}形态的${info.name}了。${info.blurb}（成长礼 60 贝壳币）`);
  return { state: next, grown: info };
}

export function addCoins(state: CareState, amount: number): void {
  // 金额必须收口：IPC 进来的 score 一旦是 NaN/Infinity，会把 coins 写成 null 并污染后续所有判断
  const delta = Number.isFinite(amount) ? amount : 0;
  const base = Number.isFinite(state.coins) ? state.coins : 0;
  state.coins = Math.max(0, Math.round(base + delta));
}

export function countTask(state: CareState, key: string, amount = 1): void {
  state.tasks.progress[key] = (state.tasks.progress[key] ?? 0) + amount;
}

export function taskProgress(state: CareState, task: TaskSpec): number {
  return Math.min(task.target, state.tasks.progress[task.key] ?? 0);
}

export function taskDone(state: CareState, task: TaskSpec): boolean {
  return taskProgress(state, task) >= task.target;
}

export function taskClaimed(state: CareState, task: TaskSpec): boolean {
  return state.tasks.claimed.includes(task.id);
}

/**
 * 按经过的 `hours` 小时结算一次。hours 可以是小数：
 * 整点之间也连续推进，睡着时精力会随时间持续回升，而不是干等整点。
 */
function advanceHour(state: CareState, time: number, hours = 1): void {
  const hour = new Date(time).getHours();
  const sleeping = state.sleepMode === 'manual' ? state.energy < SLEEP_FULL_ENERGY : isSleepHour(hour) && time >= state.awakeUntil;
  if (sleeping) {
    state.satiety = clamp(state.satiety - 1.5 * hours);
    state.mood = clamp(state.mood + 1 * hours);
    state.cleanliness = clamp(state.cleanliness - 0.5 * hours);
    state.energy = clamp(state.energy + 12 * hours);
    state.health = clamp(state.health + 1 * hours);
  } else {
    state.satiety = clamp(state.satiety - 4 * hours);
    state.mood = clamp(state.mood - (state.satiety < 30 ? 4 : 2) * hours);
    state.cleanliness = clamp(state.cleanliness - 1.5 * hours);
    state.energy = clamp(state.energy - 3 * growthOf(state.level).energyFactor * hours);
  }

  let penalty = 0;
  if (state.satiety < 20) penalty += 2;
  if (state.cleanliness < 20) penalty += 1;
  if (state.energy < 10) penalty += 1;
  state.health = clamp(state.health - Math.min(4, penalty) * hours);

  // 生病：醒着的时候健康掉得更快，心情也一直往下走；睡着则缓慢恢复
  if (state.illness !== 'none') {
    const severity = Math.max(1, state.illnessSeverity);
    state.illnessHours += (sleeping ? 0.5 : 1) * hours;
    if (sleeping) {
      state.health = clamp(state.health + 0.5 * hours);
    } else {
      state.health = clamp(state.health - (1 + severity * 1.2) * hours);
      state.mood = clamp(state.mood - 1 * hours);
    }
    if (state.illnessHours >= 8 && severity < 2) state.illnessSeverity = 2;
    if (state.illnessHours >= 20 && severity < 3) state.illnessSeverity = 3;
  }

  state.lowSatietyHours = state.satiety < 20 ? state.lowSatietyHours + hours : 0;
  state.lowEnergyHours = state.energy < 10 ? state.lowEnergyHours + hours : 0;

  // 每小时也开始发病，避免长时间离线后一次性结算漏掉“什么时候病的”
  if (state.illness === 'none') startIllnessIfNeeded(state, time);
}

function startIllnessIfNeeded(state: CareState, now: number): boolean {
  if (state.illness !== 'none') return false;
  let next: Illness = 'none';
  if (state.health < 35) next = 'cold';
  else if (state.lowSatietyHours >= 3) next = 'stomach';
  else if (state.lowEnergyHours >= 2) next = 'weak';
  if (next === 'none') return false;
  state.illness = next;
  state.illnessSeverity = 1;
  state.illnessHours = 0;
  state.diagnosed = false;
  state.prescription = null;
  state.illnessSince = now;
  pushDiary(state, now, `${symptomText(state)}好像有点不对劲。`);
  return true;
}

function cureIllness(state: CareState, now: number, reason: string): void {
  if (state.illness === 'none') return;
  const name = ILLNESS_INFO[state.illness].name;
  state.illness = 'none';
  state.illnessSeverity = 0;
  state.illnessHours = 0;
  state.diagnosed = false;
  state.prescription = null;
  state.illnessSince = 0;
  state.curedCount += 1;
  pushDiary(state, now, reason.replace('{name}', name));
}

function updateIllness(state: CareState, now: number): void {
  if (startIllnessIfNeeded(state, now)) return;
  // 轻度 + 数值都养回来，会自己好；中重度必须吃药或看医生
  const severity = Math.max(1, state.illnessSeverity);
  if (severity === 1 && state.illnessHours >= 6 && state.health >= 55 && state.satiety >= 45 && state.energy >= 35) {
    cureIllness(state, now, '睡了踏实的一觉，{name}自己好了。');
    return;
  }
  if (state.illness === 'cold' && state.health >= 70 && state.illnessHours >= 10) cureIllness(state, now, '{name}退下去了。');
  else if (state.illness === 'stomach' && state.satiety >= 60 && state.illnessHours >= 10)
    cureIllness(state, now, '肠胃缓过来了，{name}好了。');
  else if (state.illness === 'weak' && state.energy >= 70 && state.illnessHours >= 10)
    cureIllness(state, now, '精力补回来了，{name}好了。');
}

function rolloverTasks(state: CareState, now: number): void {
  const today = localDateKey(now);
  if (state.tasks.date !== today) {
    state.tasks = { date: today, progress: {}, claimed: [] };
    state.todayInteractions = 0;
  }
  if (state.lastIntimacyDate !== today) {
    state.lastIntimacyDate = today;
    state.todayIntimacy = 0;
  }
}

function completeActivity(state: CareState, now: number): void {
  const activity = state.activity;
  if (!activity || now < activity.endsAt) return;
  const growth = growthOf(state.level);
  const coins = Math.round(activity.rewardCoins * growth.coinFactor);
  addCoins(state, coins);
  state.energy = clamp(state.energy - activity.energyCost);
  const result = addExp(state, activity.rewardExp);
  Object.assign(state, result.state);
  if (activity.kind === 'work') {
    state.stats.totalWorkMinutes += Math.round((activity.endsAt - activity.startedAt) / 60_000);
    countTask(state, 'work');
    pushDiary(state, now, `干完「${activity.label}」，赚到 ${coins} 贝壳币。`);
  } else {
    state.stats.totalStudyMinutes += Math.round((activity.endsAt - activity.startedAt) / 60_000);
    pushDiary(state, now, `上完「${activity.label}」，涨了 ${activity.rewardExp} 经验。`);
  }
  state.activity = null;
}

function nextHourBoundary(time: number): number {
  const date = new Date(time);
  date.setMinutes(0, 0, 0);
  return date.getTime() + 3_600_000;
}

/** 把状态结算到 now：整点逐段推进，整点之间的零头按时间比例结算（数值随时间连续变化），单次最多补 72 小时 */
export function settle(input: CareState, now = Date.now()): CareState {
  const state = clone(input);
  if (now <= state.lastSettledAt) {
    state.lastSettledAt = Math.max(state.lastSettledAt, now);
    return state;
  }

  let cursor = state.lastSettledAt;
  const horizon = Math.min(now, state.lastSettledAt + 72 * 3_600_000);
  let hours = 0;
  // 睡满就醒：手动模式下一旦精力回满立即切回 auto，避免下一段按“醒着消耗”倒扣
  const wakeIfFull = (): void => {
    if (state.sleepMode === 'manual' && state.energy >= SLEEP_FULL_ENERGY) {
      state.sleepMode = 'auto';
      pushDiary(state, now, '睡饱了，伸了个长长的懒腰。');
    }
  };
  while (hours < 72) {
    const boundary = nextHourBoundary(cursor);
    if (boundary > horizon) break;
    advanceHour(state, cursor, (boundary - cursor) / 3_600_000);
    wakeIfFull();
    cursor = boundary;
    hours += 1;
  }
  if (horizon > cursor) {
    advanceHour(state, cursor, (horizon - cursor) / 3_600_000);
    wakeIfFull();
  }

  completeActivity(state, now);
  rolloverTasks(state, now);
  updateIllness(state, now);
  // 跨天了就补见面礼：应用常驻好几天也能每天拿到，不再只在启动时结一次
  giveLoginBonus(state, now);
  state.lastSettledAt = now;
  return state;
}

/**
 * 每天首次（跨天或启动）发见面礼：贝壳币 + 每周首次亲密度加成。
 * 同一日期重复调用是空操作，所以启动和运行时结算都可以放心调用。
 */
function giveLoginBonus(state: CareState, now: number): void {
  const today = localDateKey(now);
  if (state.lastLoginDate === today) return;
  state.lastLoginDate = today;
  addCoins(state, 20);
  pushDiary(state, now, '今天也见到你了，收下 20 枚见面贝壳币。');
  const week = weekKey(now);
  if (state.lastBonusWeek !== week) {
    state.lastBonusWeek = week;
    addIntimacy(state, 5, now);
    pushDiary(state, now, '新的一周，亲密度 +5。');
  }
}

export type InteractionId = 'pet-head' | 'feed-krill' | 'bath-bubble';

export interface InteractionOutcome {
  state: CareState;
  message: string;
  levelsGained: number;
}

/** 三个桌面互动：摸头免费；喂食与洗澡消耗背包道具，没有道具则降级为清水冲一冲 */
export function interact(state: CareState, id: InteractionId, now = Date.now()): InteractionOutcome {
  const next = settle(state, now);
  let message = '';
  let levelsGained = 0;
  next.stats.totalInteractions += 1;
  next.todayInteractions += 1;

  if (id === 'pet-head') {
    next.mood = clamp(next.mood + 8);
    next.energy = clamp(next.energy - 0.5);
    const gained = addIntimacy(next, 2, now);
    countTask(next, 'pet');
    const exp = addExp(next, 10);
    Object.assign(next, exp.state);
    levelsGained = exp.gained;
    if (next.illness !== 'none' && next.illnessSeverity >= 2) {
      message = '她勉强笑了一下：等我好一点再闹…';
    } else {
      message = gained > 0 ? '被你摸到鳍耳根了，眼睛眯成一条缝。' : '今天已经贴贴很多次啦，她偷偷笑。';
    }
  } else if (id === 'feed-krill') {
    const hasKrill = (next.inventory.krill ?? 0) > 0;
    const item = ITEMS.find((entry) => entry.id === (hasKrill ? 'krill' : 'tonic'))!;
    if (hasKrill) next.inventory.krill = (next.inventory.krill ?? 0) - 1;
    applyItemEffect(next, item);
    next.stats.totalFeeds += 1;
    countTask(next, 'feed');
    const gained = addIntimacy(next, 2, now);
    const exp = addExp(next, item.exp);
    Object.assign(next, exp.state);
    levelsGained = exp.gained;
    message = hasKrill ? '咔嚓一口，磷虾饼干碎屑沾在嘴角。' : `背包空了，只好掰半块营养剂——饱食只 +30 的将就版。`;
    if (!hasKrill) next.mood = clamp(next.mood - 4);
    if (gained === 0) message += '（今日亲密度已满）';
  } else {
    const hasSoap = (next.inventory.soap ?? 0) > 0;
    if (hasSoap) next.inventory.soap = (next.inventory.soap ?? 0) - 1;
    next.cleanliness = clamp(next.cleanliness + (hasSoap ? 35 : 10));
    next.mood = clamp(next.mood + (hasSoap ? 5 : 1));
    next.stats.totalBaths += 1;
    countTask(next, 'bath');
    const gained = addIntimacy(next, 1, now);
    const exp = addExp(next, hasSoap ? 12 : 4);
    Object.assign(next, exp.state);
    levelsGained = exp.gained;
    message = hasSoap ? '贝壳皂起了一层细泡，尾巴甩得到处都是水。' : '没有贝壳皂，只用清水冲了冲尾巴。';
    if (gained === 0) message += '（今日亲密度已满）';
  }

  next.tasks.progress = { ...next.tasks.progress };
  pushDiary(next, now, message);
  return { state: next, message, levelsGained };
}

function applyItemEffect(state: CareState, item: ItemSpec): void {
  for (const [key, value] of Object.entries(item.effect)) {
    const field = key as 'satiety' | 'mood' | 'cleanliness' | 'energy' | 'health';
    state[field] = clamp(state[field] + (value ?? 0));
  }
}

export function buyItem(state: CareState, itemId: string): { state: CareState; ok: boolean; message: string } {
  const next = clone(state);
  const item = ITEMS.find((entry) => entry.id === itemId);
  if (!item) return { state: next, ok: false, message: '商店里没有这个。' };
  if (next.coins < item.price) return { state: next, ok: false, message: '贝壳币不够，先去打份工吧。' };
  addCoins(next, -item.price);
  next.inventory[item.id] = (next.inventory[item.id] ?? 0) + 1;
  return { state: next, ok: true, message: `买下了${item.name}。` };
}

export function buyCosmetic(state: CareState, cosmeticId: string): { state: CareState; ok: boolean; message: string } {
  const next = clone(state);
  const cosmetic = COSMETICS.find((entry) => entry.id === cosmeticId);
  if (!cosmetic) return { state: next, ok: false, message: '没有这件装扮。' };
  if (next.ownedCosmetics.includes(cosmetic.id)) return { state: next, ok: true, message: '这件已经在衣柜里了。' };
  if (next.coins < cosmetic.price) return { state: next, ok: false, message: '贝壳币不够，再攒攒。' };
  addCoins(next, -cosmetic.price);
  next.ownedCosmetics.push(cosmetic.id);
  next.wearing = cosmetic.id;
  return { state: next, ok: true, message: `换上${cosmetic.name}，她在镜子前转了个圈。` };
}

export function useItem(
  state: CareState,
  itemId: string,
  now = Date.now(),
): { state: CareState; ok: boolean; message: string; levelsGained: number } {
  const next = settle(state, now);
  const item = ITEMS.find((entry) => entry.id === itemId);
  if (!item) return { state: next, ok: false, message: '背包里没有这个。', levelsGained: 0 };
  if ((next.inventory[item.id] ?? 0) <= 0) return { state: next, ok: false, message: '这件用完了。', levelsGained: 0 };

  // 药：没病先收着；吃错药会加重；对症才见效
  if (item.cures) {
    if (next.illness === 'none') return { state: next, ok: false, message: '她现在没生病，这药先收在柜子里吧。', levelsGained: 0 };
    if (next.illness !== item.cures) {
      next.inventory[item.id] = (next.inventory[item.id] ?? 0) - 1;
      next.health = clamp(next.health - 6);
      next.mood = clamp(next.mood - 8);
      next.illnessSeverity = Math.min(3, Math.max(1, next.illnessSeverity) + 1);
      pushDiary(next, now, `吃错药了，${ILLNESS_INFO[next.illness].name}反而更重。`);
      return { state: next, ok: false, message: '这药不对症，她皱着脸把水放下了。', levelsGained: 0 };
    }
    next.inventory[item.id] = (next.inventory[item.id] ?? 0) - 1;
    applyItemEffect(next, item);
    next.health = clamp(next.health + 8);
    const exp = addExp(next, item.exp + 6);
    Object.assign(next, exp.state);
    cureIllness(next, now, '吃了对症的药，{name}慢慢退下去了。');
    return { state: next, ok: true, message: `${item.name}见效了，她长出一口气。`, levelsGained: exp.gained };
  }

  next.inventory[item.id] = (next.inventory[item.id] ?? 0) - 1;
  applyItemEffect(next, item);
  const exp = addExp(next, item.exp);
  Object.assign(next, exp.state);
  if (item.taskKey === 'feed') {
    next.stats.totalFeeds += 1;
    next.stats.totalInteractions += 1;
    next.todayInteractions += 1;
    countTask(next, 'feed');
    addIntimacy(next, 1, now);
  }
  if (item.taskKey === 'bath') {
    next.stats.totalBaths += 1;
    next.stats.totalInteractions += 1;
    next.todayInteractions += 1;
    countTask(next, 'bath');
    addIntimacy(next, 1, now);
  }
  pushDiary(next, now, `用掉了${item.name}。`);
  return { state: next, ok: true, message: `用掉了${item.name}。`, levelsGained: exp.gained };
}

// ---------- 睡觉 / 叫醒 ----------
export function startSleep(state: CareState, now = Date.now()): { state: CareState; ok: boolean; message: string } {
  const next = settle(state, now);
  if (isSleeping(next, now)) return { state: next, ok: false, message: '她已经睡着了，别吵。' };
  if (next.activity) return { state: next, ok: false, message: '手上的活还没干完，等一下再睡。' };
  // 精力已经满了还硬哄她睡，下一次结算就会立刻“睡饱了醒”，凭空多一条日记
  if (next.energy >= SLEEP_FULL_ENERGY) return { state: next, ok: false, message: '她精神得很，现在根本不想睡。' };
  next.sleepMode = 'manual';
  next.awakeUntil = 0;
  pushDiary(next, now, '自己钻进被窝，说睡一会儿再起来。');
  return { state: next, ok: true, message: '那我先眯一会儿…精力满了自己会醒。' };
}

export function wakeUp(state: CareState, now = Date.now()): { state: CareState; ok: boolean; message: string } {
  const next = settle(state, now);
  if (!isSleeping(next, now)) return { state: next, ok: false, message: '她本来就醒着。' };
  const wasManual = next.sleepMode === 'manual';
  next.sleepMode = 'auto';
  next.awakeUntil = now + 3 * 3_600_000;
  next.energy = clamp(next.energy - 6);
  next.mood = clamp(next.mood - (wasManual ? 3 : 6));
  pushDiary(next, now, '被叫醒了，揉着眼睛还有点迷糊。');
  return { state: next, ok: true, message: '唔…几点了？我再缓一下。' };
}

// ---------- 看医生 ----------
export interface Diagnosis {
  illness: Exclude<Illness, 'none'>;
  name: string;
  emoji: string;
  severity: number;
  severityLabel: string;
  symptoms: string;
  advice: string;
  /** 处方药的道具 id */
  med: string;
  medName: string;
  medPrice: number;
  needHospital: boolean;
}

export interface DoctorResult {
  state: CareState;
  ok: boolean;
  fee: number;
  message: string;
  diagnosis?: Diagnosis;
  healthy?: boolean;
}

function buildDiagnosis(state: CareState): Diagnosis | undefined {
  if (state.illness === 'none') return undefined;
  const info = ILLNESS_INFO[state.illness];
  const severity = Math.max(1, Math.min(3, state.illnessSeverity));
  const med = ITEMS.find((entry) => entry.id === info.med)!;
  return {
    illness: state.illness,
    name: info.name,
    emoji: info.emoji,
    severity,
    severityLabel: SEVERITY_LABEL[severity] ?? '轻微',
    symptoms: symptomText(state),
    advice: info.advice,
    med: med.id,
    medName: med.name,
    medPrice: med.price,
    needHospital: severity >= 3,
  };
}

/** 挂号费：没病收 10；有病按严重度收，复诊便宜一半左右 */
export function doctorFee(state: CareState): number {
  if (state.illness === 'none') return 10;
  const severity = Math.max(1, Math.min(3, state.illnessSeverity));
  return state.diagnosed ? 10 + severity * 5 : 20 + severity * 10;
}

/** 挂号看医生：没病收 10 枚检查费；有病按严重度收挂号费并给处方 */
export function visitDoctor(state: CareState, now = Date.now()): DoctorResult {
  const next = settle(state, now);
  const diagnosis = buildDiagnosis(next);
  const fee = doctorFee(next);
  if (next.coins < fee) {
    return { state: next, ok: false, fee, message: `挂号要 ${fee} 枚贝壳币，还差一点。` };
  }
  addCoins(next, -fee);
  next.doctorVisits += 1;

  if (!diagnosis) {
    next.health = clamp(next.health + 1);
    pushDiary(next, now, `去诊所检查了一遍，花了 ${fee} 枚贝壳币，一切正常。`);
    return { state: next, ok: true, fee, healthy: true, message: `检查完了：她很健康，只是有点累。挂号费 ${fee} 🐚。` };
  }

  next.diagnosed = true;
  next.prescription = diagnosis.med;
  pushDiary(next, now, `看医生：${diagnosis.name}（${diagnosis.severityLabel}），处方是${diagnosis.medName}。`);
  const tail = diagnosis.needHospital ? '严重到这个程度，建议直接留院观察。' : `按时吃${diagnosis.medName}就好。`;
  return {
    state: next,
    ok: true,
    fee,
    diagnosis,
    message: `医生说是${diagnosis.name}（${diagnosis.severityLabel}）。${tail}`,
  };
}

/** 住院：花钱直接治好，但心情会掉（怕打针） */
export function hospitalize(state: CareState, now = Date.now()): { state: CareState; ok: boolean; message: string } {
  const next = settle(state, now);
  if (next.illness === 'none') return { state: next, ok: false, message: '她没生病，不用住院。' };
  const cost = 80;
  if (next.coins < cost) return { state: next, ok: false, message: `住院要 ${cost} 枚贝壳币，钱不够。` };
  addCoins(next, -cost);
  next.health = clamp(next.health + 22);
  next.energy = clamp(next.energy + 20);
  next.mood = clamp(next.mood - 8);
  if (!next.diagnosed) {
    next.diagnosed = true;
    next.prescription = ILLNESS_INFO[next.illness].med;
  }
  next.doctorVisits += 1;
  cureIllness(next, now, '在诊所住了一晚，第二天{name}就好了。');
  return { state: next, ok: true, message: `住了一晚院（−${cost} 🐚），她精神多了，只是还怕针头。` };
}

export function startJob(state: CareState, spec: JobSpec, now = Date.now()): { state: CareState; ok: boolean; message: string } {
  const next = settle(state, now);
  if (next.activity) return { state: next, ok: false, message: '手上还有活没干完。' };
  if (isSleeping(next, now)) return { state: next, ok: false, message: '她睡着了，先叫醒再说。' };
  if (next.illness !== 'none' && next.illnessSeverity >= 2) {
    return { state: next, ok: false, message: '她病着，实在没力气出门；先看医生或吃药吧。' };
  }
  if (next.energy < spec.energyCost) return { state: next, ok: false, message: '精力不够，先吃点东西或睡一觉。' };
  next.activity = {
    kind: spec.id === 'tide-song' || spec.id === 'star-chart' ? 'study' : 'work',
    id: spec.id,
    label: spec.name,
    startedAt: now,
    endsAt: now + spec.minutes * 60_000,
    rewardCoins: spec.coins,
    rewardExp: spec.exp,
    energyCost: spec.energyCost,
  };
  pushDiary(next, now, `开始${next.activity.kind === 'work' ? '打工' : '上课'}：${spec.name}。`);
  return { state: next, ok: true, message: `${spec.minutes} 分钟后回来收结果。` };
}

export function claimTask(state: CareState, taskId: string, now = Date.now()): { state: CareState; ok: boolean; message: string } {
  // 领取前先结算：否则跨过零点还没结算时，会把昨天的任务当成今天的领掉
  const next = settle(state, now);
  const task = TASKS.find((entry) => entry.id === taskId);
  if (!task) return { state: next, ok: false, message: '没有这个任务。' };
  if (!taskDone(next, task)) return { state: next, ok: false, message: '还没完成。' };
  if (taskClaimed(next, task)) return { state: next, ok: true, message: '今天领过了。' };
  next.tasks.claimed.push(task.id);
  addCoins(next, task.coins);
  const exp = addExp(next, task.exp);
  Object.assign(next, exp.state);
  return {
    state: next,
    ok: true,
    message: `领取成功：${task.coins ? `${task.coins} 贝壳币` : ''}${task.coins && task.exp ? ' + ' : ''}${task.exp ? `${task.exp} 经验` : ''}。`,
  };
}

/** 泡泡小游戏单局封顶，防止渲染进程传来离谱分数 */
export const GAME_MAX_SCORE = 500;

export function finishGame(
  state: CareState,
  score: number,
  now = Date.now(),
): { state: CareState; ok: boolean; coins: number; message: string; levelsGained: number } {
  const next = settle(state, now);
  if (isSleeping(next, now)) {
    return { state: next, ok: false, coins: 0, message: '她睡着了，泡泡等醒了再玩。', levelsGained: 0 };
  }
  if (next.illness !== 'none' && next.illnessSeverity >= 2) {
    return { state: next, ok: false, coins: 0, message: '病成这样还接泡泡，先去看医生吧。', levelsGained: 0 };
  }
  const safe = Math.max(0, Math.min(GAME_MAX_SCORE, Math.floor(Number.isFinite(score) ? score : 0)));
  const coins = safe + (safe >= 15 ? 10 : 0);
  addCoins(next, coins);
  const exp = addExp(next, 5 + Math.floor(safe / 5));
  Object.assign(next, exp.state);
  next.stats.gamesPlayed += 1;
  next.stats.bestScore = Math.max(next.stats.bestScore, safe);
  countTask(next, 'game');
  pushDiary(next, now, `接住 ${safe} 个泡泡，换到 ${coins} 枚贝壳币。`);
  return { state: next, ok: true, coins, message: `接住 ${safe} 个泡泡，+${coins} 贝壳币`, levelsGained: exp.gained };
}
