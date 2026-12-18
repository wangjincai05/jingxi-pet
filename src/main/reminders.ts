/**
 * 提醒预设与触发判定。
 * 这一层刻意不碰 electron，纯函数，方便单测——提醒节奏算错的代价是用户被乱叫。
 */
export interface Preset {
  id: string;
  name: string;
  emoji: string;
  lines: string[];
  slots?: Array<{ hour: number; minute: number }>;
  every?: { startHour: number; endHour: number; everyMinutes: number };
}

export interface PresetHit {
  preset: Preset;
  stamp: number;
}

export const PRESETS: Preset[] = [
  {
    id: 'water',
    name: '喝水提醒',
    emoji: '💧',
    lines: ['该喝水啦，杯子就在手边。', '鲸鱼每天要喝很多水的。', '一口水，换一颗清醒的脑子。'],
    every: { startHour: 9, endHour: 21, everyMinutes: 60 },
  },
  {
    id: 'sit',
    name: '久坐提醒',
    emoji: '🪑',
    lines: ['站起来伸个懒腰吧，尾巴也酸了。', '离开椅子两分钟，看看窗外。'],
    every: { startHour: 9, endHour: 21, everyMinutes: 45 },
  },
  {
    id: 'meal',
    name: '吃饭提醒',
    emoji: '🍚',
    lines: ['到饭点了，别只吃零食。', '晚饭时间，热一点的东西更好。'],
    slots: [
      { hour: 12, minute: 0 },
      { hour: 18, minute: 0 },
    ],
  },
  {
    id: 'sleep',
    name: '睡觉提醒',
    emoji: '🌙',
    lines: ['23 点我要睡了，你也早点休息。', '关掉屏幕，明天再战。'],
    slots: [{ hour: 22, minute: 50 }],
  },
  {
    id: 'study',
    name: '学习提醒',
    emoji: '📖',
    lines: ['一起念 20 分钟星图课？', '今天的课还没上呢。'],
    slots: [{ hour: 20, minute: 0 }],
  },
];

/** 把时刻截到分钟，作为去重与间隔判定的时间戳 */
export function minuteStart(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes()).getTime();
}

/**
 * 算出「这一分钟」该响的提醒。
 *
 * every 类按「距上次触发是否满 everyMinutes」判定，不能用 `minute % everyMinutes === 0`：
 * 取模只对 60 的因子成立，45 分钟会被拆成 45/15 交替（09:00、09:45、10:00…）。
 *
 * @param isEnabled 预设是否被用户打开
 * @param lastFiredAt 该预设上一次触发的时间戳（分钟起点），没触发过返回 0
 */
export function currentSlotHits(
  now: Date,
  isEnabled: (presetId: string) => boolean,
  lastFiredAt: (presetId: string) => number,
): PresetHit[] {
  const hits: PresetHit[] = [];
  const stamp = minuteStart(now);
  for (const preset of PRESETS) {
    if (!isEnabled(preset.id)) continue;
    if (preset.every) {
      const { startHour, endHour, everyMinutes } = preset.every;
      if (now.getHours() < startHour || now.getHours() >= endHour) continue;
      const last = lastFiredAt(preset.id);
      // 从没响过就按「窗口起点」算，避免刚打开就补一串；到了点立刻响一次
      if (last > 0 && stamp - last < everyMinutes * 60_000) continue;
      hits.push({ preset, stamp });
      continue;
    }
    for (const slot of preset.slots ?? []) {
      if (now.getHours() === slot.hour && now.getMinutes() === slot.minute) {
        hits.push({ preset, stamp });
      }
    }
  }
  return hits;
}
