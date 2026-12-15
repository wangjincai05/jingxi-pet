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

const sprites: Record<string, ImageBitmap> = {};
let frameIndex = 0;
let currentState = 'idle';
let frameTimer = 0;
let stateTimer = 0;
let isSleeping = false;
let isSick = false;
let shownFrame = '';
let rafId = 0;
let blinkTimer = 0;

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
  if (sprite) ctx.drawImage(sprite, 0, 0);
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

void (async () => {
  await preloadFrames();
  const payload = await api.care.get();
  applyCareState(payload);
  setState(restState());
})();
