import type { CareStatePayload, JingxiApi } from '../../shared/api';

const api: JingxiApi = window.jingxi;

interface FrameState {
  frames: string[];
  durationMs: number;
  loop: boolean;
}

const ASSET_BASE = new URL('../../assets/pet/', window.location.href).href;

const STATES: Record<string, FrameState> = {
  idle: { frames: ['idle-01.png'], durationMs: 6000, loop: true },
  blink: { frames: ['blink-01.png', 'blink-02.png', 'blink-03.png', 'blink-04.png', 'blink-05.png'], durationMs: 110, loop: false },
  happy: { frames: ['pet-01.png', 'pet-02.png', 'pet-03.png', 'pet-04.png', 'pet-05.png'], durationMs: 110, loop: false },
  eat: { frames: ['eat-01.png', 'eat-02.png', 'eat-03.png', 'eat-04.png', 'eat-05.png'], durationMs: 150, loop: false },
  bath: { frames: ['bath-01.png', 'bath-02.png', 'bath-03.png', 'bath-04.png', 'bath-05.png'], durationMs: 170, loop: false },
  notify: { frames: ['notify-01.png', 'notify-02.png', 'notify-03.png', 'notify-04.png', 'notify-05.png'], durationMs: 150, loop: false },
  sleep: { frames: ['sleep-01.png'], durationMs: 6000, loop: true },
  sick: { frames: ['sick-01.png'], durationMs: 6000, loop: true },
};

type Stage = 'loli' | 'girl' | 'lady';

/** 三个成长形态各有待机/睡觉/生病三张立绘；其余动作动画暂时只有少女形态的 */
const STAGE_ART: Record<Stage, { idle: string; sleep: string; sick: string }> = {
  loli: { idle: 'loli-idle-01.png', sleep: 'loli-sleep-01.png', sick: 'loli-sick-01.png' },
  girl: { idle: 'idle-01.png', sleep: 'sleep-01.png', sick: 'sick-01.png' },
  lady: { idle: 'lady-idle-01.png', sleep: 'lady-sleep-01.png', sick: 'lady-sick-01.png' },
};

let stage: Stage = 'girl';

/** 萝莉/御姐只有单张立绘，动作统一回落到各自形态的待机帧 */
function framesOf(stateId: string): string[] {
  const art = STAGE_ART[stage];
  if (stateId === 'idle') return [art.idle];
  if (stateId === 'sleep') return [art.sleep];
  if (stateId === 'sick') return [art.sick];
  return STATES[stateId]?.frames ?? [art.idle];
}

const COSMETIC_EMOJI: Record<string, string> = {
  'coral-tie': '🎀',
  'salt-scarf': '🧣',
  'bubble-halo': '💫',
  'star-clip': '⭐',
};

const canvas = document.getElementById('pet-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: true })!;
const container = document.getElementById('pet-container') as HTMLDivElement;
const bubble = document.getElementById('feedback-bubble') as HTMLDivElement;
const zzz = document.getElementById('zzz') as HTMLSpanElement;
const cosmetic = document.getElementById('cosmetic') as HTMLSpanElement;

const CANVAS = canvas.width;
/** 量内容框与命中判定用 1/4 分辨率就够：误差不到 1 个屏幕像素 */
const MASK_RES = 128;
const MASK_STEP = CANVAS / MASK_RES;
const HIT_ALPHA = 24;
/** 画布底部留一点，脚底投影才压在脚下而不是被窗口边缘切掉 */
const BOTTOM_INSET = 14;

interface SpriteTransform {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

const sprites: Record<string, ImageBitmap> = {};
/** 立绘四周留白很大（512 画布里人物只占中间一块），这里按内容框等比放大、底部对齐 */
let transform: SpriteTransform | null = null;
let hitMask: Uint8Array | null = null;
let hitMaskStage: Stage | null = null;

let frameIndex = 0;
let currentState = 'idle';
let frameTimer = 0;
let stateTimer = 0;
let isSleeping = false;
let isSick = false;
let shownFrame = '';
let rafId = 0;
let blinkTimer = 0;

/** 某个形态用到哪些图（待机/睡觉/生病的立绘 + 该形态的动画帧） */
function stageFrames(target: Stage): string[] {
  const names = new Set<string>();
  if (target === 'girl') for (const state of Object.values(STATES)) for (const name of state.frames) names.add(name);
  for (const name of Object.values(STAGE_ART[target])) names.add(name);
  return [...names];
}

function probeContext(): CanvasRenderingContext2D | null {
  const probe = document.createElement('canvas');
  probe.width = MASK_RES;
  probe.height = MASK_RES;
  return probe.getContext('2d', { willReadFrequently: true });
}

/** 扫一遍所有立绘，求出并集内容框，再换算成“等比放大 + 水平居中 + 底部对齐”的绘制参数 */
function buildTransform(): void {
  const pctx = probeContext();
  if (!pctx) return;
  let x0 = MASK_RES;
  let y0 = MASK_RES;
  let x1 = -1;
  let y1 = -1;
  for (const sprite of Object.values(sprites)) {
    pctx.clearRect(0, 0, MASK_RES, MASK_RES);
    pctx.drawImage(sprite, 0, 0, MASK_RES, MASK_RES);
    const { data } = pctx.getImageData(0, 0, MASK_RES, MASK_RES);
    for (let p = 0; p < MASK_RES * MASK_RES; p += 1) {
      if (data[p * 4 + 3]! <= 8) continue;
      const x = p % MASK_RES;
      const y = (p - x) / MASK_RES;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return;
  const sx = x0 * MASK_STEP;
  const sy = y0 * MASK_STEP;
  const sw = (x1 - x0 + 1) * MASK_STEP;
  const sh = (y1 - y0 + 1) * MASK_STEP;
  const scale = Math.min(CANVAS / sw, (CANVAS - BOTTOM_INSET) / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  transform = { sx, sy, sw, sh, dw, dh, dx: (CANVAS - dw) / 2, dy: CANVAS - BOTTOM_INSET - dh };
  console.info('[pet] sprite transform', JSON.stringify(transform));
}

/**
 * 命中图：把该形态会出现的所有帧按同一套变换画到小画布上取并集。
 * 窗口是透明的，但透明区域照样会截获鼠标——只有图上的像素才应该“接得住”点击。
 */
function buildHitMask(target: Stage): void {
  if (hitMask && hitMaskStage === target) return;
  const pctx = probeContext();
  if (!pctx) return;
  const mask = new Uint8Array(MASK_RES * MASK_RES);
  for (const name of stageFrames(target)) {
    const sprite = sprites[name];
    if (!sprite) continue;
    pctx.clearRect(0, 0, MASK_RES, MASK_RES);
    if (transform) {
      pctx.drawImage(
        sprite,
        transform.sx,
        transform.sy,
        transform.sw,
        transform.sh,
        transform.dx / MASK_STEP,
        transform.dy / MASK_STEP,
        transform.dw / MASK_STEP,
        transform.dh / MASK_STEP,
      );
    } else {
      pctx.drawImage(sprite, 0, 0, MASK_RES, MASK_RES);
    }
    const { data } = pctx.getImageData(0, 0, MASK_RES, MASK_RES);
    for (let p = 0; p < mask.length; p += 1) {
      if (data[p * 4 + 3]! > HIT_ALPHA) mask[p] = 1;
    }
  }
  hitMask = mask;
  hitMaskStage = target;
  sendMask();
}

/**
 * 把命中图和画布在窗口里的位置交给主进程。
 * 主进程靠轮询光标位置判断穿刺，不走 setIgnoreMouseEvents(forward)——实测 Windows 上
 * 一旦进入穿透就再也收不到转发的 mousemove，桌宠会从此点不动。
 */
function sendMask(): void {
  if (!hitMask) return;
  const rect = canvas.getBoundingClientRect();
  api.pet.mask({
    res: MASK_RES,
    bits: hitMask,
    rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
  });
}

/** 静止时的“底态”：睡着优先，其次生病，最后普通待机 */
function restState(): string {
  return isSleeping ? 'sleep' : isSick ? 'sick' : 'idle';
}

/**
 * 直接整帧替换：一次 clearRect + 一次 drawImage，同一帧内完成。
 * 不做多帧叠加——素材的各帧本身就是不同画，叠起来会变成双影（看起来就是闪）。
 */
function draw(): void {
  rafId = 0;
  const sprite = sprites[shownFrame];
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!sprite) return;
  if (!transform) {
    ctx.drawImage(sprite, 0, 0);
    return;
  }
  ctx.drawImage(sprite, transform.sx, transform.sy, transform.sw, transform.sh, transform.dx, transform.dy, transform.dw, transform.dh);
}

function paint(nextName: string): void {
  if (nextName === shownFrame) return;
  shownFrame = nextName;
  if (!rafId) rafId = window.requestAnimationFrame(draw);
}

function playFrames(): void {
  const state = STATES[currentState] ?? STATES.idle!;
  const list = framesOf(currentState);
  const name = list[frameIndex % list.length];
  if (name) paint(name);
  frameIndex += 1;
  if (!state.loop && frameIndex >= list.length) {
    frameTimer = window.setTimeout(() => setState(restState()), state.durationMs);
    return;
  }
  frameTimer = window.setTimeout(playFrames, state.durationMs);
}

/** 只有少女形态有眨眼帧；6–10 秒随机眨一次，待机才眨 */
function scheduleBlink(): void {
  window.clearTimeout(blinkTimer);
  if (stage !== 'girl') return;
  blinkTimer = window.setTimeout(
    () => {
      if (currentState === 'idle' && !isSleeping && !isSick) setState('blink');
    },
    6000 + Math.random() * 4000,
  );
}

function setState(stateId: string): void {
  window.clearTimeout(frameTimer);
  window.clearTimeout(blinkTimer);
  if (stateId === 'sleep') {
    isSleeping = true;
    currentState = 'sleep';
    frameIndex = 0;
    container.classList.add('sleeping');
  } else if (stateId === 'sick') {
    currentState = 'sick';
    frameIndex = 0;
    container.classList.toggle('sleeping', isSleeping);
    container.classList.add('sick');
  } else if (stateId === 'idle') {
    currentState = 'idle';
    frameIndex = 0;
    container.classList.remove('sick');
    if (!isSleeping) container.classList.remove('sleeping');
    scheduleBlink();
  } else {
    currentState = STATES[stateId] ? stateId : 'idle';
    frameIndex = 0;
    container.classList.toggle('sleeping', isSleeping);
  }
  zzz.hidden = !isSleeping;
  playFrames();
}

function playTransient(stateId: string, durationMs: number): void {
  if (!STATES[stateId]) return;
  window.clearTimeout(stateTimer);
  if (stage !== 'girl') {
    // 非少女形态没有动作帧：不换图，只让立绘轻轻跳一下做反馈，避免体型突变
    setState(restState());
    container.classList.remove('hop');
    void container.offsetWidth;
    container.classList.add('hop');
    stateTimer = window.setTimeout(() => container.classList.remove('hop'), Math.min(durationMs, 1500));
    return;
  }
  setState(stateId);
  stateTimer = window.setTimeout(() => setState(restState()), durationMs);
}

function showBubble(text: string): void {
  bubble.textContent = text;
  bubble.classList.add('show');
  window.clearTimeout((bubble as HTMLDivElement & { timer?: number }).timer);
  (bubble as HTMLDivElement & { timer?: number }).timer = window.setTimeout(() => bubble.classList.remove('show'), 2600);
}

function applyCareState(payload: CareStatePayload): void {
  const wasSleeping = isSleeping;
  const wasSick = isSick;
  const nextStage = payload.growth?.stage ?? 'girl';
  const stageChanged = nextStage !== stage && Boolean(STAGE_ART[nextStage]);
  if (STAGE_ART[nextStage]) stage = nextStage;
  container.dataset.stage = stage;
  isSleeping = payload.sleeping;
  isSick = payload.care.illness !== 'none';
  zzz.hidden = !isSleeping;
  container.classList.toggle('sleeping', isSleeping);
  container.classList.toggle('sick', isSick && !isSleeping);
  if (
    stageChanged ||
    ((wasSleeping !== isSleeping || wasSick !== isSick) && (currentState === 'idle' || currentState === 'sleep' || currentState === 'sick'))
  ) {
    setState(restState());
  }
  if (stageChanged) {
    container.classList.remove('grow-flash');
    void container.offsetWidth;
    container.classList.add('grow-flash');
    window.setTimeout(() => container.classList.remove('grow-flash'), 2000);
    window.setTimeout(() => buildHitMask(stage), 0);
  }
  const emoji = payload.care.wearing ? COSMETIC_EMOJI[payload.care.wearing] : '';
  cosmetic.hidden = !emoji;
  cosmetic.textContent = emoji ?? '';
}

// 全部帧先解码成 ImageBitmap：画的时候直接贴图，不会再出现「图还没解出来」的空档
async function preloadFrames(): Promise<void> {
  const names = new Set<string>();
  for (const state of Object.values(STATES)) for (const name of state.frames) names.add(name);
  for (const art of Object.values(STAGE_ART)) for (const name of Object.values(art)) names.add(name);
  await Promise.all(
    [...names].map(
      (name) =>
        new Promise<void>((resolve) => {
          const image = new Image();
          image.onload = () => {
            createImageBitmap(image)
              .then((bitmap) => {
                sprites[name] = bitmap;
                resolve();
              })
              .catch(() => resolve());
          };
          image.onerror = () => resolve();
          image.src = `${ASSET_BASE}${name}`;
        }),
    ),
  );
}

// ---------- 指针：拖拽 vs 点击 ----------
let pointerDown = false;
let dragging = false;
let clickTimer = 0;
let startCursor = { x: 0, y: 0 };

container.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  pointerDown = true;
  dragging = false;
  startCursor = { x: event.screenX, y: event.screenY };
  try {
    container.setPointerCapture(event.pointerId);
  } catch {
    // 合成事件或指针已失效时忽略
  }
  api.pet.dragStart(event.screenX, event.screenY);
});

container.addEventListener('pointermove', (event) => {
  if (!pointerDown) return;
  const distance = Math.hypot(event.screenX - startCursor.x, event.screenY - startCursor.y);
  if (!dragging && distance > 4) dragging = true;
  if (dragging) api.pet.dragMove(event.screenX, event.screenY);
});

function releasePointer(event: PointerEvent): void {
  try {
    if (container.hasPointerCapture(event.pointerId)) container.releasePointerCapture(event.pointerId);
  } catch {
    // 忽略失效指针
  }
}

container.addEventListener('pointerup', (event) => {
  if (!pointerDown) return;
  pointerDown = false;
  releasePointer(event);
  api.pet.dragEnd();
  if (dragging) return;
  window.clearTimeout(clickTimer);
  clickTimer = window.setTimeout(() => {
    void api.care.action({ type: 'interact', id: 'pet-head' });
  }, 190);
});

container.addEventListener('dblclick', () => {
  window.clearTimeout(clickTimer);
  api.dashboard.open();
});

container.addEventListener('pointercancel', (event) => {
  pointerDown = false;
  releasePointer(event);
  api.pet.dragEnd();
});

container.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  api.pet.contextMenu();
});

// 待机时只靠 CSS 的慢速浮动/呼吸维持"活着"，不再穿插换图，避免任何抽帧感

api.pet.onPlay(({ stateId, durationMs }) => playTransient(stateId, durationMs));
api.pet.onBubble((text) => showBubble(text));
api.care.onState((payload) => applyCareState(payload));
// 尺寸档位变了，画布在窗口里的位置也跟着变，把命中图的位置重报一次
window.addEventListener('resize', () => sendMask());

void (async () => {
  await preloadFrames();
  buildTransform();
  const payload = await api.care.get();
  applyCareState(payload);
  setState(restState());
  // 命中图只服务点击穿透，放到第一帧之后算，别拖慢启动
  window.setTimeout(() => buildHitMask(stage), 0);
})();
