// The name and caption beside each plant. Edit freely.
//
//   name  = a phrase that suits the plant + 的 + the plant (plants.js). Your two strongest habits choose the plant.
//   facts = did (strongest) + did (second): what your hand really did, told a few different ways
//   last  = a playful line that belongs to that plant (the end of its row in plants.js)
// {n} becomes the number of circles, dots, pauses or colours. Phrases seen recently are skipped.
const cn = n => n > 99 ? String(n) : n < 11 ? '零一二三四五六七八九十'[n] : (n < 20 ? '' : cn(Math.floor(n / 10))) + '十' + (n % 10 ? cn(n % 10) : '');
const num = n => n === 2 ? '两' : cn(n);

const HABITS = [
  { id: 'one', when: d => d.strokes === 1 ? 1.3 : 0,
    did: ['只用了一笔', '从头到尾就一笔', '一笔画到了底'] },
  { id: 'circles', when: d => d.circles >= 3 ? .9 + d.circles / 20 : 0, count: d => d.circles,
    did: ['画了{n}个圈', '绕出{n}个圈', '留下{n}个圈'] },
  { id: 'dots', when: d => d.dots >= 4 ? .9 + d.dots / 15 : 0, count: d => d.dots,
    did: ['点了{n}个点', '落下{n}个小点', '撒了{n}个点'] },
  { id: 'pauses', when: d => d.pauses >= 2 ? 1 + d.pauses / 10 : 0, count: d => d.pauses,
    did: ['停下来{n}次', '歇了{n}次笔', '中途停了{n}次'] },
  { id: 'again', when: d => d.again > .3 ? .8 + d.again : 0,
    did: ['在老地方画了又画', '把同一处描了又描', '总回到同一个地方'] },
  { id: 'long', when: d => d.longest > 900 ? .8 + Math.min(.6, d.longest / 9000) : 0,
    did: d => d.strokes === 1 ? ['走了很远', '画得很长', '一直画到很远'] : ['有一条线走了很远', '拉了一条很长的线', '让一条线跑出好远'] },
  { id: 'turns', when: d => d.corners >= 6 ? .8 + Math.min(.5, d.corners / 40) : 0,
    did: ['转了很多急弯', '拐出好多尖角', '一路折来折去'] },
  { id: 'fast', when: d => d.speed > .5 ? .6 + d.speed / 2 : 0,
    did: ['画得飞快', '画得像一阵风', '一下子就画开了'] },
  { id: 'slow', when: d => d.speed < .13 ? .75 : 0,
    did: ['画得很慢', '画得不慌不忙', '慢慢地画'] },
  { id: 'colours', when: d => d.colours >= 4 ? .78 : 0, count: d => d.colours,
    did: ['用了{n}种颜色', '挑了{n}种颜色', '把{n}种颜色都用上了'] },
  { id: 'room', when: d => d.room < .25 ? .7 : 0,
    did: ['留了大半张白纸', '只画了一小块地方', '让大半张纸空着'] },
  { id: 'bends', when: d => d.bends >= 4 && d.corners < 6 ? .5 : 0,
    did: ['让线弯来弯去', '画了好多弯', '画得弯弯绕绕'] },
  { id: 'none', when: () => .1, count: d => d.strokes,
    did: ['落笔{n}次', '画了{n}笔', '添了{n}笔'] },
];
// Lines shown lately, so new plants don't repeat them.
const SAID = 'shanhushu.said';
let said = [];
try { said = JSON.parse(localStorage.getItem(SAID)) || []; } catch { said = []; }

// met: plants already in the diary; used: phrases already on its pages, so none shows twice
function speak(d, met = new Set(), used = new Set()) {
  const [[, a], [, b]] = HABITS.map(h => [h.when(d), h]).sort((x, y) => y[0] - x[0]);
  let n = d.seed >>> 0;
  const pick = list => {
    // prefer lines never shown lately; if all have been, take the one shown longest ago
    const fresh = list.filter(l => !said.includes(l));
    n = Math.imul(n ^ n >>> 15, 2654435761) + 40503 >>> 0;
    const line = fresh.length ? fresh[(n >>> 8) % fresh.length] : list.reduce((o, l) => said.lastIndexOf(l) < said.lastIndexOf(o) ? l : o);
    said = [...said.filter(l => l !== line), line].slice(-240);
    return line;
  };
  const facts = a.id === 'none' || b.id === 'none' ? [a] : b.id === 'one' ? [b, a] : [a, b];
  const did = facts.map(h => pick(typeof h.did === 'function' ? h.did(d) : h.did).replace('{n}', h.count ? num(h.count(d)) : ''));
  const plant = plantFor(a.id, b.id, d.seed, met);
  const fronts = frontsOf(plant), free = fronts.filter(w => !used.has(w));
  const words = [pick(free.length ? free : fronts) + '的' + plant[0], '你' + did.join(facts[0].id === 'one' ? '，' : pick(['，还', '，也'])) + '。', plant[6]];
  try { localStorage.setItem(SAID, JSON.stringify(said)); } catch { /* private browsing: fine without */ }
  return { words, plant };
}
