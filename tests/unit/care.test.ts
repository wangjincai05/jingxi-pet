import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addIntimacy,
  buyItem,
  checkGrowth,
  claimTask,
  createState,
  expToNext,
  finishGame,
  GAME_MAX_SCORE,
  GROWTH,
  growthOf,
  hospitalize,
  isSleeping,
  JOBS,
  localDateKey,
  migrateState,
  settle,
  startJob,
  startSleep,
  TASKS,
  useItem,
  interact,
  visitDoctor,
  wakeUp,
  type CareState,
} from '../../src/main/care';

const DAY = 86_400_000;

function at(hour: number): number {
  return new Date(2026, 11, 14, hour, 0, 0, 0).getTime();
}

test('成长阈值：1–9 萝莉 / 10–19 少女 / 20–30 御姐', () => {
  assert.equal(growthOf(1).stage, 'loli');
  assert.equal(growthOf(9).stage, 'loli');
  assert.equal(growthOf(10).stage, 'girl');
  assert.equal(growthOf(19).stage, 'girl');
  assert.equal(growthOf(20).stage, 'lady');
  assert.equal(growthOf(30).stage, 'lady');
  assert.equal(GROWTH.length, 3);
});

test('新存档不触发成长庆祝', () => {
  const fresh = createState(at(10));
  assert.equal(fresh.level, 1);
  assert.equal(fresh.growthSeen, 'loli');
  assert.equal(checkGrowth(fresh, at(10)).grown, null);
});

test('跨过 Lv.10 只庆祝一次并送 60 贝壳币', () => {
  const fresh = createState(at(10));
  const level10: CareState = { ...fresh, level: 10, growthSeen: 'loli', coins: 100 };
  const grown = checkGrowth(level10, at(10));
  assert.equal(grown.grown?.stage, 'girl');
  assert.equal(grown.state.coins, 160);
  assert.ok(grown.state.diary.some((line) => line.includes('少女形态')));
  assert.equal(checkGrowth(grown.state, at(10)).grown, null);
});

test('老存档迁移：补齐形态与今日互动字段', () => {
  const legacy = migrateState({ level: 21, intimacy: 120 } as Partial<CareState>);
  assert.equal(legacy.v, 4);
  assert.equal(legacy.growthSeen, 'lady');
  assert.equal(legacy.todayInteractions, 0);
  assert.equal(migrateState(null).todayInteractions, 0);
});

test('老存档嵌套结构缺失也不会让界面读到 undefined', () => {
  const broken = migrateState({
    tasks: {} as CareState['tasks'],
    stats: {} as CareState['stats'],
    diary: null as unknown as string[],
    inventory: null as unknown as Record<string, number>,
    level: 99,
    illness: 'flu' as CareState['illness'],
  });
  assert.deepEqual(broken.tasks.progress, {});
  assert.deepEqual(broken.tasks.claimed, []);
  assert.equal(broken.level, 30);
  assert.equal(broken.illness, 'none');
  assert.ok(Array.isArray(broken.diary));
  assert.equal(typeof broken.stats.totalInteractions, 'number');
  assert.equal(broken.inventory.krill, 2);
});

test('亲密度按形态倍率换算', () => {
  const fresh = createState(at(10));
  assert.equal(addIntimacy({ ...fresh, level: 1, todayIntimacy: 0, lastIntimacyDate: '' }, 10), 12);
  assert.equal(addIntimacy({ ...fresh, level: 12, todayIntimacy: 0, lastIntimacyDate: '' }, 10), 10);
  assert.equal(addIntimacy({ ...fresh, level: 25, todayIntimacy: 0, lastIntimacyDate: '' }, 10), 9);
});

test('清醒一小时精力消耗随形态变化', () => {
  const drain = (level: number): number => {
    const base = at(10);
    const seeded: CareState = {
      ...createState(base),
      level,
      energy: 90,
      satiety: 90,
      mood: 90,
      cleanliness: 90,
      health: 90,
      lastSettledAt: base,
      awakeUntil: 0,
      sleepMode: 'auto',
      illness: 'none',
      activity: null,
    };
    return Math.round((90 - settle(seeded, base + 3_600_000 + 5_000).energy) * 100) / 100;
  };
  assert.ok(Math.abs(drain(1) - 3.45) < 0.35);
  assert.ok(Math.abs(drain(12) - 3) < 0.3);
  assert.ok(Math.abs(drain(25) - 2.7) < 0.3);
});

test('打工金币按形态倍率结算', () => {
  const spec = JOBS[0]!;
  const coinsFor = (level: number): number => {
    const base = at(9);
    const seeded: CareState = { ...createState(base), level, energy: 90, lastSettledAt: base, awakeUntil: 0 };
    const started = startJob(seeded, spec, base);
    assert.equal(started.ok, true);
    return settle(started.state, base + spec.minutes * 60_000 + 5_000).coins - seeded.coins;
  };
  assert.equal(coinsFor(12), spec.coins);
  assert.equal(coinsFor(25), Math.round(spec.coins * 1.2));
});

test('互动计入今日互动与累计互动', () => {
  const now = at(10);
  const state = createState(now);
  const after = interact(state, 'pet-head', now).state;
  assert.equal(after.todayInteractions, 1);
  assert.equal(after.stats.totalInteractions, 1);
});

test('使用道具喂食也计入今日互动', () => {
  const now = at(10);
  const state: CareState = { ...createState(now), inventory: { krill: 1, soap: 1 } };
  const result = useItem(state, 'krill', now);
  assert.equal(result.ok, true);
  assert.equal(result.state.todayInteractions, 1);
  assert.equal(result.state.stats.totalFeeds, 1);
});

test('跨天后今日互动归零', () => {
  const day1 = at(10);
  const state: CareState = {
    ...createState(day1),
    todayInteractions: 7,
    tasks: { date: localDateKey(day1), progress: {}, claimed: [] },
    lastSettledAt: day1,
  };
  const next = settle(state, day1 + DAY);
  assert.equal(next.todayInteractions, 0);
  assert.equal(next.tasks.date, localDateKey(day1 + DAY));
});

test('经验曲线与睡眠时段', () => {
  assert.equal(expToNext(1), 100);
  assert.equal(expToNext(10), 640);
  const base = createState(at(10));
  const night = new Date(2026, 11, 14, 23, 30).getTime();
  assert.equal(isSleeping(base, at(10)), false);
  assert.equal(isSleeping(base, night), true);
  assert.equal(isSleeping({ ...base, awakeUntil: night + 3 * 3_600_000 }, night), false);
});

test('手动睡眠能补精力，睡饱自动醒，中途可叫醒', () => {
  const t0 = at(10);
  const H = 3_600_000;
  const slept = startSleep({ ...createState(t0), energy: 30 }, t0);
  assert.equal(slept.ok, true);
  const recovered = settle({ ...slept.state, lastSettledAt: t0 }, t0 + 6 * H);
  assert.ok(recovered.energy > 80);
  assert.equal(recovered.sleepMode, 'auto');
  const napping = settle({ ...slept.state, lastSettledAt: t0 }, t0 + 2 * H);
  assert.equal(wakeUp(napping, t0 + 2 * H).ok, true);
});

test('睡觉持续回能：不等整点也涨，回到 100 才醒', () => {
  const t0 = at(10);
  const slept = startSleep({ ...createState(t0), energy: 30 }, t0).state;
  const after5m = settle(slept, t0 + 5 * 60_000);
  assert.ok(after5m.energy >= 31, `5 分钟就该回 1 点，实际 ${after5m.energy}`);
  const after30m = settle(slept, t0 + 30 * 60_000);
  assert.ok(Math.abs(after30m.energy - 36) < 0.2, `半小时应回到 36，实际 ${after30m.energy}`);
  const afterFull = settle(slept, t0 + 6 * 3_600_000);
  assert.equal(afterFull.energy, 100);
  assert.equal(afterFull.sleepMode, 'auto');
  assert.ok(afterFull.diary.some((line) => line.includes('睡饱了')));
});

test('桌面投喂与洗澡都计入累计记录和每日任务', () => {
  const now = at(10);
  const fed = interact(createState(now), 'feed-krill', now).state;
  assert.equal(fed.stats.totalFeeds, 1);
  assert.equal(fed.tasks.progress.feed, 1);
  const bathed = interact(fed, 'bath-bubble', now).state;
  assert.equal(bathed.stats.totalBaths, 1);
  assert.equal(bathed.tasks.progress.bath, 1);
  assert.equal(bathed.stats.totalFeeds, 1);
});

test('健康过低会生病，醒着持续恶化', () => {
  const t0 = at(10);
  const H = 3_600_000;
  const sick = settle({ ...createState(t0), health: 30, coins: 300, lastSettledAt: t0 }, t0 + H);
  assert.equal(sick.illness, 'cold');
  const before = sick.health;
  const worse = settle(sick, t0 + 6 * H);
  assert.ok(worse.health < before);
  assert.ok(settle(worse, t0 + 13 * H).illnessSeverity >= 2);
});

test('看医生拿处方，吃错药加重，对症药治愈', () => {
  const t0 = at(10);
  const H = 3_600_000;
  const sick = settle({ ...createState(t0), health: 10, coins: 500, lastSettledAt: t0 }, t0 + 3 * H);
  assert.equal(sick.illness, 'cold');
  const doc = visitDoctor(sick, t0 + 4 * H);
  assert.equal(doc.ok, true);
  assert.equal(doc.diagnosis?.name, '感冒');
  assert.equal(doc.state.prescription, 'cold-med');
  assert.ok(doc.state.coins < sick.coins);

  const wrong = useItem({ ...doc.state, inventory: { 'energy-med': 1 } }, 'energy-med', t0 + 5 * H);
  assert.equal(wrong.ok, false);
  assert.ok(wrong.state.illnessSeverity > doc.state.illnessSeverity);

  const right = useItem({ ...doc.state, inventory: { 'cold-med': 1 } }, 'cold-med', t0 + 6 * H);
  assert.equal(right.ok, true);
  assert.equal(right.state.illness, 'none');
  assert.equal(right.state.curedCount, 1);
});

test('没病不吃药，住院可直接治愈', () => {
  const t0 = at(10);
  const H = 3_600_000;
  const noNeed = useItem({ ...createState(t0), inventory: { 'cold-med': 1 } }, 'cold-med', t0);
  assert.equal(noNeed.ok, false);
  assert.equal(noNeed.state.inventory['cold-med'], 1);

  const sev = settle({ ...createState(t0), health: 10, coins: 500, lastSettledAt: t0 }, t0 + 30 * H);
  assert.equal(sev.illnessSeverity, 3);
  const hosp = hospitalize(sev, t0 + 31 * H);
  assert.equal(hosp.ok, true);
  assert.equal(hosp.state.illness, 'none');
});

test('病重或睡着时不能打工，药可以买', () => {
  const t0 = at(10);
  const sickWorker: CareState = { ...createState(t0), illness: 'cold', illnessSeverity: 2 };
  assert.equal(startJob(sickWorker, JOBS[0]!, t0).ok, false);

  const slept = startSleep({ ...createState(t0), energy: 20 }, t0);
  assert.equal(slept.ok, true);
  assert.equal(startJob({ ...slept.state, lastSettledAt: t0 }, JOBS[0]!, t0 + 60_000).ok, false);

  const bought = buyItem({ ...createState(t0), coins: 100 }, 'cold-med');
  assert.equal(bought.ok, true);
  assert.equal(bought.state.inventory['cold-med'], 1);
});

test('单跳损耗小于显示精度也要累积（回归：零头被四舍五入吃掉）', () => {
  const t0 = at(10);
  const after = settle(createState(t0), t0 + 30_000); // 清醒 30 秒，饱食掉 4/h → 0.033
  assert.notEqual(after.satiety, 80);
  assert.ok(after.satiety < 80 && after.satiety > 79.9, `30 秒后饱食应略低于 80，实际 ${after.satiety}`);
});

test('每 30 秒一跳连续跑 8 小时，与一次性结算等价（回归：常驻时数值全程不动）', () => {
  const start = at(10);
  const oneShot = settle(createState(start), start + 8 * 3_600_000);

  let ticked = createState(start);
  for (let i = 1; i <= 8 * 120; i += 1) {
    ticked = settle(ticked, start + i * 30_000);
  }

  for (const key of ['satiety', 'mood', 'cleanliness', 'energy', 'health'] as const) {
    assert.ok(Math.abs(ticked[key] - oneShot[key]) < 0.1, `${key}：逐跳 ${ticked[key]} vs 一次性 ${oneShot[key]}`);
  }
  assert.ok(ticked.satiety < 79, `8 小时后饱食应明显下降，实际还在 ${ticked.satiety}`);
  assert.ok(ticked.energy < 80, `8 小时后精力应明显下降，实际还在 ${ticked.energy}`);
});

test('见面礼由结算发：常驻跨天也能每天拿到，且一天只发一次', () => {
  const day1 = new Date(2026, 11, 14, 9, 0, 0, 0).getTime();
  const day2 = new Date(2026, 11, 15, 9, 0, 0, 0).getTime();
  const fresh = { ...createState(day1), coins: 100 };

  const first = settle(fresh, day1 + 60_000);
  assert.equal(first.coins, 100, '同一天不该重复发见面礼');

  const crossed = settle(first, day2);
  assert.equal(crossed.coins, 120, '跨天应补 20 枚见面礼');
  assert.equal(crossed.lastLoginDate, localDateKey(day2));

  const again = settle(crossed, day2 + 60_000);
  assert.equal(again.coins, 120, '同一天再结算不该重复发');
});

test('跨零点先结算再领任务：昨天的进度不能当今天的领', () => {
  const lateNight = new Date(2026, 11, 14, 23, 59, 0, 0).getTime();
  const afterMidnight = new Date(2026, 11, 15, 0, 1, 0, 0).getTime();
  const seeded: CareState = {
    ...createState(lateNight),
    tasks: { date: '2026-12-14', progress: { pet: 3 }, claimed: [] },
    lastSettledAt: lateNight,
  };
  const claimed = claimTask(seeded, TASKS.find((task) => task.id === 'pet3')!.id, afterMidnight);
  assert.equal(claimed.ok, false);
  assert.equal(claimed.state.tasks.date, '2026-12-15');
});

test('泡泡：睡着不能玩，分数有上限，NaN 不会把贝壳币写成 null', () => {
  const t0 = at(10);
  const asleep = startSleep({ ...createState(t0), energy: 20 }, t0);
  assert.equal(finishGame({ ...asleep.state, lastSettledAt: t0 }, 30, t0 + 60_000).ok, false);

  const lucky = finishGame(createState(t0), 99999, t0 + 60_000);
  assert.equal(lucky.ok, true);
  assert.equal(lucky.state.stats.bestScore, GAME_MAX_SCORE);

  const nan = finishGame(createState(t0), Number.NaN, t0 + 60_000);
  assert.equal(nan.ok, true);
  assert.equal(nan.coins, 0);
  assert.ok(Number.isFinite(nan.state.coins));
});

test('精力满时哄睡会被拒绝，不会凭空多一条睡饱了', () => {
  const t0 = at(10);
  const full: CareState = { ...createState(t0), energy: 100 };
  const refused = startSleep(full, t0);
  assert.equal(refused.ok, false);
  assert.equal(refused.state.sleepMode, 'auto');
  assert.ok(!refused.state.diary.some((line) => line.includes('睡饱了')));

  const tired = startSleep({ ...createState(t0), energy: 40 }, t0);
  assert.equal(tired.ok, true);
});
