import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createState } from '../src/main/care';

// QA 用：把存档写成指定等级/形态，方便截图核对三套立绘
const level = Number(process.argv[2] ?? '1');
const stage = process.argv[3];
const state = createState();
state.level = level;
state.exp = 10;
state.satiety = 85;
state.mood = 88;
state.cleanliness = 88;
state.energy = 90;
state.health = 90;
state.coins = 300;
state.intimacy = 220;
state.growthSeen = (stage as typeof state.growthSeen) || (level >= 20 ? 'lady' : level >= 10 ? 'girl' : 'loli');
state.diary = ['潮声里醒过来，先熟悉一下这间小屋。', '今天的状态还行，可以慢慢把数值养起来。'];
const file = path.join(process.env.APPDATA ?? '', '鲸汐桌宠', 'care-state.json');
writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
console.log(`seeded level=${state.level} growthSeen=${state.growthSeen} -> ${file}`);
