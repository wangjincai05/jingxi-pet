import assert from 'node:assert/strict';
import test from 'node:test';
import { currentSlotHits } from '../../src/main/reminders';

/** 从 start 起按分钟推进，返回每个预设真正触发的时间（HH:mm），触发后记录 lastFired */
function simulate(start: Date, minutes: number, ids: string[]): Record<string, string[]> {
  const fired: Record<string, string[]> = {};
  const last = new Map<string, number>();
  const enabled = new Set(ids);
  for (let i = 0; i < minutes; i += 1) {
    const now = new Date(start.getTime() + i * 60_000);
    const hits = currentSlotHits(
      now,
      (id) => enabled.has(id),
      (id) => last.get(id) ?? 0,
    );
    for (const hit of hits) {
      const label = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      (fired[hit.preset.id] ??= []).push(label);
      last.set(hit.preset.id, hit.stamp);
    }
  }
  return fired;
}

const gapMinutes = (stamps: string[]): number[] => {
  const toMinutes = (label: string): number => {
    const [hour, minute] = label.split(':').map(Number);
    return (hour ?? 0) * 60 + (minute ?? 0);
  };
  return stamps.slice(1).map((label, index) => toMinutes(label) - toMinutes(stamps[index]!));
};

test('久坐提醒真的每 45 分钟响一次，不再是 45/15 交替', () => {
  const start = new Date(2026, 11, 14, 9, 0, 0, 0);
  const fired = simulate(start, 3 * 60, ['sit']);
  const stamps = fired.sit ?? [];
  assert.deepEqual(stamps.slice(0, 5), ['09:00', '09:45', '10:30', '11:15']);
  assert.deepEqual(
    gapMinutes(stamps),
    stamps.slice(1).map(() => 45),
  );
});

test('喝水提醒每小时一次，且只在 9–21 点窗口内', () => {
  const start = new Date(2026, 11, 14, 8, 0, 0, 0);
  const fired = simulate(start, 14 * 60, ['water']);
  const stamps = fired.water ?? [];
  assert.equal(stamps[0], '09:00');
  assert.equal(stamps.at(-1), '20:00');
  assert.deepEqual(
    gapMinutes(stamps),
    stamps.slice(1).map(() => 60),
  );
});

test('定点提醒只在指定分钟响，一天只响一次', () => {
  const start = new Date(2026, 11, 14, 0, 0, 0, 0);
  const fired = simulate(start, 24 * 60, ['meal', 'sleep', 'study']);
  assert.deepEqual(fired.meal, ['12:00', '18:00']);
  assert.deepEqual(fired.sleep, ['22:50']);
  assert.deepEqual(fired.study, ['20:00']);
});

test('关掉的提醒不会响', () => {
  const start = new Date(2026, 11, 14, 9, 0, 0, 0);
  const fired = simulate(start, 60, []);
  assert.deepEqual(fired, {});
});
