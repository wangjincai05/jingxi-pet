import {
  COSMETICS,
  doctorFee,
  expToNext,
  GROWTH,
  growthOf,
  ILLNESS_INFO,
  isSleeping,
  ITEMS,
  JOBS,
  LESSONS,
  SEVERITY_LABEL,
  stageOf,
  symptomText,
  TASKS,
  taskClaimed,
  taskDone,
  taskProgress,
  type CareState,
} from '../../main/care';
import type { CareStatePayload, RemindersView, SettingsView } from '../../shared/api';

const api = window.jingxi;
const AVATARS: Record<string, string> = {
  loli: new URL('../../assets/pet/loli-idle-01.png', window.location.href).href,
  girl: new URL('../../assets/pet/core-ip.png', window.location.href).href,
  lady: new URL('../../assets/pet/lady-idle-01.png', window.location.href).href,
};
const AVATAR = AVATARS.girl!;

let care: CareState;
let sleeping = false;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function toast(message: string): void {
  let box = document.querySelector<HTMLDivElement>('.toast');
  if (!box) {
    box = el('div', 'toast');
    document.body.appendChild(box);
  }
  box.textContent = message;
  box.classList.add('show');
  window.clearTimeout((box as HTMLDivElement & { timer?: number }).timer);
  (box as HTMLDivElement & { timer?: number }).timer = window.setTimeout(() => box?.classList.remove('show'), 2600);
}

const $ = (id: string): HTMLElement => document.getElementById(id)!;

const avatar = $('pet-avatar') as HTMLImageElement;
avatar.src = AVATAR;
$('pet-name').textContent = '鲸汐';

const VITALS = [
  { key: 'satiety', emoji: '🍤', label: '饱食', low: 40 },
  { key: 'mood', emoji: '😊', label: '心情', low: 30 },
  { key: 'cleanliness', emoji: '🫧', label: '清洁', low: 30 },
  { key: 'energy', emoji: '⚡', label: '精力', low: 30 },
  { key: 'health', emoji: '❤️', label: '健康', low: 40 },
] as const;

const ILLNESS_TEXT: Record<string, string> = {
  none: '',
  cold: '🤧 感冒中：健康低、吹了冷风会得，先看医生拿处方，按时吃感冒药。',
  stomach: '🤢 肠胃不适：饱食长期过低导致，先喂点温和的东西，再用肠胃药。',
  weak: '💤 虚弱：精力耗尽太久，让她睡一觉或吃复元散。',
};

const SEVERITY_HINT = ['', '轻微，养一养可能自己好', '明显，必须吃药', '严重，建议留院'];

function renderHeader(): void {
  $('level-label').textContent = `Lv.${care.level}`;
  const stage = stageOf(care.intimacy);
  const growth = growthOf(care.level);
  $('stage-label').textContent = `${stage.emoji} ${stage.label}`;
  $('growth-label').textContent = `${growth.emoji} ${growth.label} · ${growth.name}`;
  $('pet-name').textContent = growth.name;
  avatar.src = AVATARS[growth.stage] ?? AVATAR;
  const need = expToNext(care.level);
  ($('exp-fill') as HTMLDivElement).style.width = `${care.level >= 30 ? 100 : Math.round(Math.min(1, care.exp / need) * 100)}%`;
  $('exp-text').textContent = care.level >= 30 ? '已满级 · 羁绊长在' : `${Math.round(care.exp)} / ${need} 经验`;
  $('coins').textContent = String(care.coins);
  $('intimacy').textContent = String(care.intimacy);
  $('today-interactions').textContent = String(care.todayInteractions);
  $('sleep-badge').hidden = !sleeping;
  const cosmetic = COSMETICS.find((entry) => entry.id === care.wearing);
  const badge = $('avatar-badge') as HTMLSpanElement;
  badge.hidden = !cosmetic;
  badge.textContent = cosmetic?.emoji ?? '';
  $('pet-line').textContent = cosmetic
    ? `戴着${cosmetic.name}${sleeping ? '，已经睡着了' : ''}`
    : sleeping
      ? '这个点她睡着了，语气软软的'
      : `深海来的鲸灵 · ${growth.label}形态`;
}

function renderVitals(): void {
  const box = $('vitals');
  box.replaceChildren();
  for (const vital of VITALS) {
    const value = Math.round(care[vital.key]);
    const cell = el('div', 'vital');
    if (value < vital.low * 0.5) cell.classList.add('critical');
    else if (value < vital.low) cell.classList.add('low');
    const top = el('div', 'vital-top');
    top.append(el('span', 'vital-label', `${vital.emoji}${vital.label}`), el('span', 'vital-value', String(value)));
    const bar = el('div', 'vital-bar');
    const fill = el('div', 'vital-fill');
    fill.style.width = `${value}%`;
    bar.appendChild(fill);
    cell.append(top, bar);
    box.appendChild(cell);
  }
}

function renderBanners(): void {
  const illness = $('illness');
  const text = ILLNESS_TEXT[care.illness] ?? '';
  illness.hidden = !text;
  if (text) {
    const sev = Math.max(1, care.illnessSeverity);
    const name = ILLNESS_INFO[care.illness as keyof typeof ILLNESS_INFO]?.name ?? '';
    const label = care.diagnosed ? `${name}（${SEVERITY_LABEL[sev]}）` : '还没确诊';
    illness.textContent = `${ILLNESS_TEXT[care.illness]} —— 现在：${label}。${symptomText(care)}`;
  }
  const activity = $('activity-banner');
  if (!care.activity) {
    activity.hidden = true;
  } else {
    const left = Math.max(0, care.activity.endsAt - Date.now());
    activity.hidden = false;
    activity.textContent = `⏳ ${care.activity.label}中，还剩 ${Math.floor(left / 60_000)}:${String(Math.floor((left % 60_000) / 1000)).padStart(2, '0')}，结束后自动结算。`;
  }
}

function renderStatus(): void {
  const statusLine = $('status-line');
  const boundary = new Date(care.lastSettledAt);
  boundary.setMinutes(0, 0, 0);
  const next = new Date(boundary.getTime() + 3_600_000);
  const rate = sleeping
    ? '睡眠结算：饱食 −1.5 / 心情 +1 / 清洁 −0.5 / 精力 +12 / 健康 +1'
    : '清醒结算：饱食 −4 / 心情 −2（饿时 −4）/ 清洁 −1.5 / 精力 −3';
  statusLine.replaceChildren();
  const first = el('div');
  first.append(
    el('b', undefined, sleeping ? '🌙 正在睡觉 ' : '☀️ 清醒中 '),
    document.createTextNode(sleeping ? '（23:00–08:00 放缓消耗、精力回升）' : '（每小时结算一次）'),
  );
  const third = el('div');
  third.append(
    document.createTextNode('下次结算 '),
    el('b', undefined, `${String(next.getHours()).padStart(2, '0')}:00`),
    document.createTextNode(` · 今日亲密度 ${care.todayIntimacy}/60`),
  );
  statusLine.append(first, el('div', undefined, rate), third);

  const work = $('work-status');
  if (care.activity) {
    const left = Math.max(0, care.activity.endsAt - Date.now());
    work.replaceChildren(
      el('b', undefined, `${care.activity.label}进行中 `),
      document.createTextNode(`还剩 ${Math.floor(left / 60_000)}:${String(Math.floor((left % 60_000) / 1000)).padStart(2, '0')}。`),
    );
  } else {
    work.textContent = sleeping ? '这个点她该睡了，白天再安排打工和上课。' : '现在空闲，可以安排一份工或一节课。';
  }
}

function actionBtn(label: string, opts: { disabled?: boolean; primary?: boolean; onClick: () => void }): HTMLButtonElement {
  const btn = el('button', `interaction-btn${opts.primary ? ' primary' : ''}`, label);
  btn.type = 'button';
  btn.disabled = Boolean(opts.disabled);
  btn.addEventListener('click', opts.onClick);
  return btn;
}

function renderInteractions(): void {
  const box = $('interactions-list');
  box.replaceChildren();
  const sleepingNow = isSleeping(care);
  if (sleepingNow) {
    box.appendChild(actionBtn('⏰ 叫醒她', { onClick: () => void act({ type: 'wake' }, '她醒了') }));
  } else {
    box.appendChild(actionBtn('💗 摸摸头', { onClick: () => void act({ type: 'interact', id: 'pet-head' }, '') }));
    box.appendChild(actionBtn('🍤 喂点吃的', { onClick: () => void act({ type: 'interact', id: 'feed-krill' }, '') }));
    box.appendChild(actionBtn('🫧 洗个澡', { onClick: () => void act({ type: 'interact', id: 'bath-bubble' }, '') }));
    box.appendChild(actionBtn('🌙 哄她睡觉', { onClick: () => void act({ type: 'sleep' }, '她去睡了') }));
  }
  if (care.illness !== 'none') {
    box.appendChild(
      actionBtn(`🏥 去诊所（${illnessNameSafe()}）`, {
        primary: true,
        onClick: () => {
          document.querySelector<HTMLElement>('.tab[data-tab="clinic"]')?.click();
        },
      }),
    );
  }
}

function illnessNameSafe(): string {
  if (care.illness === 'none') return '';
  return ILLNESS_INFO[care.illness].name;
}

function renderClinic(): void {
  const card = $('clinic-now');
  const actions = $('clinic-actions');
  const log = $('clinic-log');
  card.replaceChildren();
  actions.replaceChildren();
  log.replaceChildren();

  const sick = care.illness !== 'none';
  const sev = Math.max(1, care.illnessSeverity);
  card.append(el('div', 'clinic-title', sick ? `🏥 门诊记录 · ${care.diagnosed ? '已确诊' : '待确诊'}` : '🏥 今天状态不错'));

  if (sick && care.illness !== 'none') {
    const info = ILLNESS_INFO[care.illness];
    card.append(
      el('div', 'clinic-row', `症状：${symptomText(care)}`),
      el('div', 'clinic-row', `诊断：${care.diagnosed ? `${info.name}（${SEVERITY_LABEL[sev]}）` : '还没看医生，看不出是什么病'}`),
      el('div', 'clinic-row', `判断：${SEVERITY_HINT[sev] ?? ''}`),
      el(
        'div',
        'clinic-row',
        care.diagnosed
          ? `处方：${info.advice}${care.prescription ? `（${ITEMS.find((i) => i.id === care.prescription)?.name ?? ''}）` : ''}`
          : '要不要花一点贝壳币，让医生看一眼？',
      ),
      el('div', 'clinic-row', `健康 ${Math.round(care.health)} · 生病已 ${Math.round(care.illnessHours)} 小时`),
    );
  } else {
    card.append(
      el('div', 'clinic-row', `健康 ${Math.round(care.health)} · 累计生病 ${care.curedCount} 次，已治好`),
      el('div', 'clinic-row', '老医生一边擦眼镜一边说：她挺好的，就是别总让她空着肚子熬夜。'),
    );
  }

  const fee = doctorFee(care);
  actions.appendChild(
    actionBtn(sick ? `🩺 挂号看医生（${fee} 🐚）` : `🩺 做个常规检查（${fee} 🐚）`, {
      primary: true,
      disabled: care.coins < fee,
      onClick: () => void act({ type: 'doctor' }, '检查完了'),
    }),
  );
  if (sick && sev >= 3) {
    actions.appendChild(
      actionBtn('🛏️ 留院观察（80 🐚）', {
        disabled: care.coins < 80,
        onClick: () => void act({ type: 'hospital' }, '她住院了'),
      }),
    );
  }
  if (sick && care.diagnosed && care.prescription) {
    const med = ITEMS.find((item) => item.id === care.prescription);
    if (med) {
      const owned = care.inventory[med.id] ?? 0;
      actions.appendChild(
        actionBtn(owned > 0 ? `💊 吃${med.name}（库存 ${owned}）` : `🛒 买${med.name}（${med.price} 🐚）`, {
          disabled: owned === 0 && care.coins < med.price,
          onClick: () => void act(owned > 0 ? { type: 'use', id: med.id } : { type: 'buy', id: med.id }, owned > 0 ? '吃下去了' : '买好了'),
        }),
      );
    }
  }
  actions.appendChild(
    isSleeping(care)
      ? actionBtn('⏰ 叫醒她', { onClick: () => void act({ type: 'wake' }, '她醒了') })
      : actionBtn('🌙 让她去睡', { disabled: Boolean(care.activity), onClick: () => void act({ type: 'sleep' }, '她去睡了') }),
  );

  const history = care.diary
    .filter((line) => /医生|诊所|处方|药|住院/.test(line))
    .slice(-8)
    .reverse();
  if (!history.length) log.appendChild(el('p', 'hint', '还没有就诊记录。'));
  for (const line of history) log.appendChild(el('div', 'row', line));
}

function renderDiary(): void {
  const list = $('diary-list');
  list.replaceChildren();
  for (const line of [...care.diary].reverse().slice(0, 12)) list.appendChild(el('li', undefined, line));
}

function renderShop(): void {
  const items = $('shop-items');
  const cosmetics = $('shop-cosmetics');
  items.replaceChildren();
  cosmetics.replaceChildren();
  for (const item of ITEMS) {
    const tile = el('div', 'tile');
    const head = el('div', 'tile-head');
    head.append(el('span', undefined, item.emoji), el('span', undefined, item.name));
    tile.append(head, el('div', 'tile-desc', item.desc));
    const foot = el('div', 'tile-foot');
    foot.append(el('span', 'price', `${item.price} 🐚`));
    const btn = el('button', 'shop-btn', '买');
    btn.type = 'button';
    btn.disabled = care.coins < item.price;
    btn.addEventListener('click', () => void act({ type: 'buy', id: item.id }, '买下了'));
    foot.appendChild(btn);
    tile.appendChild(foot);
    items.appendChild(tile);
  }
  for (const entry of COSMETICS) {
    const owned = care.ownedCosmetics.includes(entry.id);
    const tile = el('div', 'tile');
    const head = el('div', 'tile-head');
    head.append(el('span', undefined, entry.emoji), el('span', undefined, entry.name));
    tile.append(head, el('div', 'tile-desc', entry.desc));
    const foot = el('div', 'tile-foot');
    foot.append(el('span', 'price', owned ? '已拥有' : `${entry.price} 🐚`));
    const btn = el('button', 'shop-btn', owned ? (care.wearing === entry.id ? '穿着中' : '换上') : '买');
    btn.type = 'button';
    btn.disabled = owned ? care.wearing === entry.id : care.coins < entry.price;
    btn.addEventListener(
      'click',
      () => void act(owned ? { type: 'wear', id: entry.id } : { type: 'buy-cosmetic', id: entry.id }, '换好了'),
    );
    foot.appendChild(btn);
    tile.appendChild(foot);
    cosmetics.appendChild(tile);
  }
}

function renderBag(): void {
  const items = $('bag-items');
  const cosmetics = $('bag-cosmetics');
  items.replaceChildren();
  cosmetics.replaceChildren();
  const owned = ITEMS.filter((item) => (care.inventory[item.id] ?? 0) > 0);
  if (!owned.length) items.appendChild(el('p', 'hint', '背包空了，去商店补点饼干和贝壳皂。'));
  for (const item of owned) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('div', 'row-title', `${item.emoji} ${item.name} ×${care.inventory[item.id]}`), el('div', 'row-desc', item.desc));
    const btn = el('button', 'use-btn', '使用');
    btn.type = 'button';
    btn.addEventListener('click', () => void act({ type: 'use', id: item.id }, '用掉了'));
    row.append(main, btn);
    items.appendChild(row);
  }
  if (!care.ownedCosmetics.length) cosmetics.appendChild(el('p', 'hint', '衣柜还空着。'));
  for (const id of care.ownedCosmetics) {
    const entry = COSMETICS.find((item) => item.id === id);
    if (!entry) continue;
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('div', 'row-title', `${entry.emoji} ${entry.name}`), el('div', 'row-desc', entry.desc));
    const btn = el('button', 'use-btn', care.wearing === id ? '已穿戴' : '换上');
    btn.type = 'button';
    btn.disabled = care.wearing === id;
    btn.addEventListener('click', () => void act({ type: 'wear', id }, '换好了'));
    row.append(main, btn);
    cosmetics.appendChild(row);
  }
}

function renderWork(): void {
  const jobs = $('job-list');
  const lessons = $('lesson-list');
  jobs.replaceChildren();
  lessons.replaceChildren();
  const build = (container: HTMLElement, list: typeof JOBS): void => {
    for (const spec of list) {
      const row = el('div', 'row');
      const main = el('div', 'row-main');
      const reward = spec.coins > 0 ? `${spec.coins} 🐚 · ${spec.exp} 经验` : `${spec.exp} 经验`;
      main.append(
        el('div', 'row-title', `${spec.emoji} ${spec.name}`),
        el('div', 'row-desc', `${spec.minutes} 分钟 · ${reward} · 精力 −${spec.energyCost}`),
      );
      const btn = el('button', 'use-btn', '开工');
      btn.type = 'button';
      btn.disabled = Boolean(care.activity) || care.energy < spec.energyCost || sleeping;
      btn.addEventListener('click', () => void act({ type: 'job', id: spec.id }, '安排好了'));
      row.append(main, btn);
      container.appendChild(row);
    }
  };
  build(jobs, JOBS);
  build(lessons, LESSONS);
}

function renderTasks(): void {
  const list = $('task-list');
  list.replaceChildren();
  for (const task of TASKS) {
    const done = taskDone(care, task);
    const claimed = taskClaimed(care, task);
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(
      el('div', 'row-title', `${task.emoji} ${task.name}`),
      el(
        'div',
        `row-desc${done ? ' done' : ''}`,
        `${taskProgress(care, task)} / ${task.target} · 奖励 ${task.coins ? `${task.coins} 🐚` : `${task.exp} 经验`}`,
      ),
    );
    const progress = el('div', 'progress');
    const fill = el('i');
    fill.style.width = `${(taskProgress(care, task) / task.target) * 100}%`;
    progress.appendChild(fill);
    main.appendChild(progress);
    const btn = el('button', 'claim-btn', claimed ? '已领' : '领取');
    btn.type = 'button';
    btn.disabled = claimed || !done;
    btn.addEventListener('click', () => void act({ type: 'claim', id: task.id }, '领取成功'));
    row.append(main, btn);
    list.appendChild(row);
  }
}

function renderSaveInfo(): void {
  const box = $('save-info');
  box.replaceChildren();
  const hours = Math.round(((care.stats.totalWorkMinutes + care.stats.totalStudyMinutes) / 60) * 10) / 10;
  const rows: Array<[string, string]> = [
    ['累计互动', `${care.stats.totalInteractions} 次`],
    ['累计投喂', `${care.stats.totalFeeds} 次`],
    ['累计洗澡', `${care.stats.totalBaths} 次`],
    ['打工学习', `${hours} 小时`],
    ['泡泡最好成绩', `${care.stats.bestScore} 个`],
    ['今日亲密度', `${care.todayIntimacy} / 60`],
    ['等级', `Lv.${care.level}`],
  ];
  for (const [label, value] of rows) {
    const row = el('div', 'row');
    row.append(el('div', 'row-title', label), el('div', 'row-desc', value));
    box.appendChild(row);
  }
}

function renderGrowth(): void {
  const box = $('growth-card');
  const growth = growthOf(care.level);
  const next = GROWTH.find((entry) => entry.minLevel > care.level);
  box.replaceChildren();

  // 一行主信息：当前形态 + 进度条 + 目标
  const top = el('div', 'growth-top');
  top.append(el('span', 'growth-current', `${growth.emoji} ${growth.label} · ${growth.name}`));
  const bar = el('div', 'growth-bar');
  const fill = el('div', 'growth-fill');
  const span = growth.maxLevel - growth.minLevel + 1;
  const done = care.level - growth.minLevel + 1;
  fill.style.width = `${next ? Math.round((done / span) * 100) : 100}%`;
  bar.appendChild(fill);
  top.append(bar, el('span', 'growth-range', next ? `→ ${next.label} Lv.${next.minLevel}` : '最终形态'));
  box.appendChild(top);

  box.appendChild(
    el('p', 'growth-next', next ? `再升 ${next.minLevel - care.level} 级长成${next.label}的${next.name}` : '已经长到御姐，长到顶了。'),
  );

  // 详细设定收进折叠区，避免长期占着首屏
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = '形态说明与特性';
  details.appendChild(summary);
  details.appendChild(el('p', 'growth-desc', growth.blurb));
  details.appendChild(el('p', 'growth-perk', `特性：${growth.perks}`));
  box.appendChild(details);
}

/** 头部、资产、五维、状态栏这些常驻区域 */
function renderChrome(): void {
  renderHeader();
  renderVitals();
  renderBanners();
  renderStatus();
  renderGrowth();
  renderInteractions();
  $('game-best').textContent = String(care.stats.bestScore);
}

function activeTab(): string {
  return document.querySelector<HTMLElement>('.tab.active')?.dataset.tab ?? 'care';
}

/** 只渲染当前页签，避免每次状态变化把九个面板全部重建 */
function renderPanel(tab: string): void {
  switch (tab) {
    case 'clinic':
      renderClinic();
      break;
    case 'work':
      renderWork();
      break;
    case 'shop':
      renderShop();
      break;
    case 'bag':
      renderBag();
      break;
    case 'tasks':
      renderTasks();
      break;
    case 'settings':
      renderSaveInfo();
      break;
    case 'remind':
      void renderReminders();
      break;
    case 'care':
    default:
      renderDiary();
      break;
  }
}

function renderAll(): void {
  renderChrome();
  renderPanel(activeTab());
}

function activateTab(tab: string): void {
  const button = document.querySelector<HTMLElement>(`.tab[data-tab="${tab}"]`);
  const panel = document.getElementById(`panel-${tab}`);
  if (!button || !panel) return;
  document.querySelectorAll('.tab').forEach((node) => node.classList.remove('active'));
  document.querySelectorAll('.panel').forEach((node) => node.classList.remove('active'));
  button.classList.add('active');
  panel.classList.add('active');
  renderPanel(tab);
}

async function act(action: { type: string; id?: string; score?: number }, fallback: string): Promise<void> {
  // 主进程 commitState 会广播 care:state，界面由 onState 统一刷新，这里不再二次拉取
  const result = await api.care.action(action);
  if (action.type === 'interact') return;
  if (action.type === 'game' && result.ok && result.coins !== undefined) {
    toast(`接住泡泡，+${result.coins} 贝壳币`);
    return;
  }
  const message = result.ok === false ? (result.message ?? '这一步没成功，看看数值或贝壳币够不够。') : (result.message ?? fallback);
  if (message) toast(message);
}

function applySnapshot(snapshot: CareStatePayload): void {
  care = snapshot.care;
  sleeping = snapshot.sleeping;
  renderAll();
}

// ---------- 标签页 ----------
$('tabs').addEventListener('click', (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>('.tab');
  if (!tab?.dataset.tab) return;
  activateTab(tab.dataset.tab);
});

// ---------- 设置 ----------
const toggleTop = $('toggle-always-on-top');
const toggleThrough = $('toggle-click-through');
const sizeSelector = $('size-selector');

function paintSettings(settings: SettingsView): void {
  toggleTop.classList.toggle('active', settings.alwaysOnTop);
  toggleTop.setAttribute('aria-checked', String(settings.alwaysOnTop));
  toggleThrough.classList.toggle('active', settings.clickThrough);
  toggleThrough.setAttribute('aria-checked', String(settings.clickThrough));
  sizeSelector.querySelectorAll<HTMLElement>('.size-btn').forEach((btn) => {
    btn.classList.toggle('active', Math.abs(Number(btn.dataset.scale) - settings.petScale) < 0.01);
  });
}

toggleTop.addEventListener('click', async () => {
  const current = await api.settings.get();
  paintSettings(await api.settings.update({ alwaysOnTop: !current.alwaysOnTop }));
});
toggleThrough.addEventListener('click', async () => {
  const current = await api.settings.get();
  paintSettings(await api.settings.update({ clickThrough: !current.clickThrough }));
});
sizeSelector.addEventListener('click', async (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('.size-btn');
  if (!target) return;
  paintSettings(await api.settings.update({ petScale: Number(target.dataset.scale) }));
});
$('close-btn').addEventListener('click', () => api.dashboard.close());
$('reset-save').addEventListener('click', async () => {
  await api.care.action({ type: 'reset' });
  applySnapshot(await api.care.get());
  toast('一切从头开始，重新认识一次吧。');
});

// ---------- 提醒 ----------
async function renderReminders(view?: RemindersView): Promise<void> {
  const data = view ?? (await api.reminders.get());
  const presets = $('preset-list');
  presets.replaceChildren();
  for (const preset of data.presets) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('div', 'row-title', `${preset.emoji} ${preset.name}`), el('div', 'row-desc', preset.detail));
    const toggle = el('div', `toggle${preset.enabled ? ' active' : ''}`);
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', String(preset.enabled));
    toggle.addEventListener('click', async () => {
      await renderReminders(await api.reminders.toggle(preset.id));
    });
    row.append(main, toggle);
    presets.appendChild(row);
  }
  const own = $('own-reminders');
  own.replaceChildren();
  const upcoming = [...data.custom].filter((item) => !item.notified).sort((a, b) => a.dueAt - b.dueAt);
  if (!upcoming.length) own.appendChild(el('p', 'hint', '未来没有排定的提醒。'));
  for (const item of upcoming.slice(0, 8)) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    const due = new Date(item.dueAt);
    main.append(
      el('div', 'row-title', item.text),
      el(
        'div',
        'row-desc',
        `${String(due.getMonth() + 1).padStart(2, '0')}/${String(due.getDate()).padStart(2, '0')} ${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`,
      ),
    );
    const btn = el('button', 'claim-btn', '删除');
    btn.type = 'button';
    btn.addEventListener('click', async () => renderReminders(await api.reminders.remove(item.id)));
    row.append(main, btn);
    own.appendChild(row);
  }
}

$('custom-add').addEventListener('click', async () => {
  const text = ($('custom-text') as HTMLInputElement).value.trim();
  const minutes = Math.max(1, Math.min(1440, Number(($('custom-minutes') as HTMLInputElement).value) || 30));
  if (!text) {
    toast('先写一句要提醒的话。');
    return;
  }
  ($('custom-text') as HTMLInputElement).value = '';
  await renderReminders(await api.reminders.add(text, minutes));
  toast(`好，${minutes} 分钟后叫你。`);
});

// ---------- 泡泡小游戏 ----------
const gameArea = $('game-area');
const gameStart = $('game-start') as HTMLButtonElement;
let gameScore = 0;
let gameTimer = 0;
let gameSpawn = 0;
let gameRunning = false;

function cleanupGame(): void {
  gameRunning = false;
  window.clearInterval(gameTimer);
  window.clearInterval(gameSpawn);
  gameArea.querySelectorAll('.bubble').forEach((node) => node.remove());
  gameStart.hidden = false;
  gameStart.textContent = '再来一局';
}

function spawnBubble(): void {
  const bubble = el('button', 'bubble');
  bubble.type = 'button';
  const size = 30 + Math.round(Math.random() * 16);
  bubble.style.width = `${size}px`;
  bubble.style.height = `${size}px`;
  bubble.style.left = `${5 + Math.random() * 78}%`;
  bubble.style.animationDuration = `${3.2 + Math.random() * 2.2}s`;
  bubble.addEventListener('animationend', () => bubble.remove());
  bubble.addEventListener('click', () => {
    if (!gameRunning) return;
    gameScore += 1;
    $('game-score').textContent = String(gameScore);
    bubble.remove();
  });
  gameArea.appendChild(bubble);
}

gameStart.addEventListener('click', () => {
  cleanupGame();
  gameRunning = true;
  gameScore = 0;
  $('game-score').textContent = '0';
  gameStart.hidden = true;
  const endsAt = Date.now() + 20_000;
  $('game-time').textContent = '20';
  gameSpawn = window.setInterval(spawnBubble, 480);
  gameTimer = window.setInterval(() => {
    const left = Math.max(0, endsAt - Date.now());
    $('game-time').textContent = String(Math.ceil(left / 1000));
    if (left > 0) return;
    cleanupGame();
    void act({ type: 'game', score: gameScore }, '这局结束了');
  }, 200);
});

// ---------- 心跳：只在打工/上课倒计时时每秒刷新状态文案 ----------
window.setInterval(() => {
  if (document.hidden || !care.activity) return;
  renderBanners();
  renderStatus();
}, 1000);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void api.care.get().then((snapshot) => applySnapshot(snapshot));
});

api.care.onState((payload) => {
  const scrollTop = document.querySelector('.content-scroll')?.scrollTop ?? 0;
  applySnapshot(payload);
  const scroller = document.querySelector<HTMLElement>('.content-scroll');
  if (scroller) scroller.scrollTop = scrollTop;
});
api.reminders.onState((view) => {
  if ($('panel-remind').classList.contains('active')) void renderReminders(view);
});
api.settings.onState((settings) => paintSettings(settings as SettingsView));
api.dashboard.onTab((tab) => activateTab(tab));

window.__jingxiCare = () => care;

void (async () => {
  applySnapshot(await api.care.get());
  paintSettings(await api.settings.get());
  if (activeTab() === 'remind') await renderReminders();
})();
