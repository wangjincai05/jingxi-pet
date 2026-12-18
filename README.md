# 鲸汐桌宠 · jingxi-pet

<p align="center">
  <img src="src/assets/pet/core-ip.png" width="180" alt="鲸汐 · 原创鲸鱼娘立绘">
</p>

<p align="center">
  <b>原创桌面宠物 · 完全离线运行 · 无账号、无联网请求</b><br>
  <sub>Electron + TypeScript · v0.6 · Windows</sub>
</p>

<p align="center">
  <a href="https://github.com/wangjincai05/jingxi-pet/actions/workflows/ci.yml"><img src="https://github.com/wangjincai05/jingxi-pet/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

一只住在屏幕右下角的鲸鱼娘。她会饿、会困、会生病，会长大，也会提醒你喝水和别久坐。
全部逻辑在本地运行，不请求任何网络接口，存档就是你自己电脑上的三个 JSON 文件。

---

## 它能做什么

| | |
| --- | --- |
| **五维养成** | 饱食 · 心情 · 清洁 · 精力 · 健康。饱食/健康低于 40、其余低于 30 变黄，再砍一半变红 |
| **三段成长** | 1–9 级 萝莉·小汐 → 10–19 级 少女·鲸汐 → 20–30 级 御姐·汐姐，满级 30。立绘、头像、名字、口吻都会变 |
| **作息** | 默认 23:00–08:00 自动入睡（可切手动）。睡着后躺床盖被，消耗变慢、精力回复，此时不能喂食洗澡打工 |
| **生病与诊所** | 长期照顾不周会生病（感冒 / 肠胃 / 体虚，1–3 级）。1 级可自愈，2 级以上必须吃药或住院；吃错药会加重 |
| **小屋面板** | 3×3 九宫格：照料 / 诊所 / 打工学习 / 商店 / 背包 / 任务 / 泡泡 / 提醒 / 设置 |
| **经济系统** | 贝壳币、亲密度（每日上限 60，分五个阶段）、离线补算最多 72 小时 |
| **番茄式提醒** | 喝水 / 久坐 / 吃饭 / 睡觉 / 学习，右键直接勾选开合，也支持自定义提醒 |
| **窗口控制** | 桌宠大小 143 / 176 / 220 / 264 px（窗口宽度，立绘按内容框等比放大到底部对齐）、总在最前、鼠标穿透、一键归位右下角 |
| **托盘常驻** | 关窗口不会退出，右键桌宠或托盘图标 →「退出鲸汐」才是真退出；单实例锁，不会重复启动 |

## 技术要点

- **TypeScript strict**（含 `noUncheckedIndexedAccess`），`npm run typecheck` 0 错误。
- **主进程是唯一状态源**。`src/main/care.ts` 是纯函数领域层（`settle` / `interact` / `useItem` / `startJob` / `visitDoctor` / `claimTask` …），`src/main/main.ts` 负责窗口、托盘、菜单、提醒与 IPC；两个渲染进程只做展示与转发，通过 `preload` 暴露的 `window.jingxi` 桥接。
- **原子写存档**：`tmp` + `rename`，中途断电也不会写坏 JSON。数值按 30 秒结算一次，零头只留在内存里，每分钟最多落盘一次；每个用户动作和退出时立即落盘。
- **esbuild 打包**：`build.mjs` 把主进程、preload 和两个 renderer 打进 `app/`；素材按 `SKIP_ASSET` 过滤（素材处理报告与没在用的备选帧不进包），并在打包后反查“被排除的素材确实没被引用”，引用到就构建失败；`--package` 再把 Electron 运行时拷进 `release/鲸汐桌宠/`，并顺手用 `resedit` 改写 exe 的图标与版本信息。
- **无渲染框架**：原生 DOM + CSS，零运行时依赖。
- **不闪烁**：桌宠单帧渲染（每帧先清空再画一张图，不做跨帧叠加），待机只用一条 CSS 浮动动画，立绘启动时预解码成位图，变暗用透明度而非滤镜。实测 CPU 占用约 10%，180 帧 p95 17.7 ms，屏幕取样亮度波动 0.91/255。
- **只有立绘接鼠标**：渲染进程按当前形态把所有帧的 alpha 并集成一张 128×128 命中图报给主进程，主进程每 80 ms 读一次系统光标位置决定 `setIgnoreMouseEvents`。不走 `forward: true`——Windows 上进入穿透后收不到转发来的 mousemove，窗口会从此点不动。

## 快速开始

需要 **Node.js ≥ 20**（`engines` 已声明）与 Windows。

```bash
npm install

npm run build        # 编译到 app/
npm run dev          # 编译并启动 Electron
npm start            # 直接跑已编译的 app/
npm run package:win  # 产出 release/鲸汐桌宠/鲸汐桌宠.exe（约 195 MB）
```

检查与格式化：

```bash
npm run typecheck    # tsc --noEmit
npm run test         # node --test，29 个领域规则与提醒调度用例
npm run format       # prettier --write
```

首次运行会在 `%APPDATA%\鲸汐桌宠\` 生成存档：

```
settings.json      窗口 / 大小 / 置顶 / 穿透等设置
care-state.json    养成存档（等级、数值、背包、日记…）
reminders.json     提醒开关与自定义提醒
renderer.log       运行日志（排查问题用）
```

想重来一遍：删掉 `care-state.json`，或用小屋「设置」页的重置存档。

## 项目结构

```
src/
├─ main/
│  ├─ main.ts        窗口 / 托盘 / 菜单 / 提醒 / IPC
│  └─ care.ts        领域规则（纯函数，可单测）
├─ preload/
│  └─ preload.ts     window.jingxi 桥
├─ renderer/
│  ├─ pet/           桌宠本体（透明无边框窗口）
│  └─ dashboard/     小屋面板（560×780）
├─ shared/
│  └─ api.ts         主↔渲染进程的类型契约
└─ assets/
   ├─ pet/           原创立绘（三段形态 × idle/eat/bath/blink/sick/sleep…）
   └─ tray/          托盘图标
tests/unit/          care.ts 与 reminders.ts 的规则用例
tools/               QA 辅助脚本（PowerShell 取样 + tsx 造存档）
build.mjs            esbuild 打包与发布流程
```

`app/`、`release/`、`qa/`、`node_modules/` 都是构建或验证产物，已在 `.gitignore` 中排除。

## 常见问题

- **双击没反应？** 可能已在运行（单实例锁），先看托盘图标。
- **桌宠找不到了？** 右键托盘鲸鱼图标 →「回到屏幕右下角」，或在小屋「设置」页重置位置。
- **点不到桌宠后面的窗口？** 右键 → 显示设置 → 勾「鼠标穿透」。
- **会联网、会上传数据吗？** 不会，代码里没有任何网络请求。

## License

双授权，代码与美术素材分开：

- **源码**（`src/`、`tests/`、`tools/`、`build.mjs` 及配置文件）：[MIT](LICENSE)，© 2026 wangjincai05。
- **原创美术素材**（`src/assets/` 下的立绘、精灵图、图标）：**CC BY-NC 4.0**（全文见 [LICENSE-ASSETS.txt](LICENSE-ASSETS.txt)）。署名即可非商业使用，**不得用于商业用途**，不得声称与本项目作者存在关联。

## 原创性声明

- 角色「鲸汐」为原创鲸鱼娘设定：鲸尾、鳍耳、水手领外套、蓝白配色，全部立绘为本项目单独生成。
- 玩法框架参考经典桌面宠物的通用养成逻辑（喂食、清洁、打工、学习、装扮、提醒等），**未使用**任何第三方宠物的名称、角色、素材、界面或文案。
- 仅借鉴「鲸鱼 + 蓝白 + 简洁科技感」这一视觉方向，未复刻任何现有品牌标识、图形或商标。
- 本项目与任何公司、品牌无关联。
