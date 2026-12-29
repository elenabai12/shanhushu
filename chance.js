// What the four seasons don't decide: gusts, passing rain, and years that are never quite the same.
// One thing at a time, with long quiet stretches between. Only leaves, fruit and seeds ever leave; the drawn lines always stay.
const CHANCE = {
  quiet: [28, 55],            // seconds between one small event and the next
  first: [10, 22],            // seconds before the first one
  rain: .3,                   // how often it is rain instead of wind (never in late autumn or winter)
  gust: 46,                   // how far a strong gust bends the plant
  seasons: [14, 19, 11, 16],  // usual seconds of summer, autumn, winter, spring; each year stretches or shrinks them
  uneven: .35,                // by how much
};
// A few plants have a habit of their own.
const HABIT_OF = {
  'Taraxacum mongolicum': 'fluff',      // 蒲公英: one gust and most of it floats away
  'Mimosa pudica': 'shy',               // 含羞草: folds where it is tapped
  'Epiphyllum oxypetalum': 'brief',     // 昙花: mostly closed, opens for a few seconds
  'Codariocalyx motorius': 'dance',     // 舞草: dances by itself
  'Impatiens balsamina': 'pop',         // 凤仙花: tap it and the seeds jump
  'Ecballium elaterium': 'pop',         // 喷瓜: the same, only more so
};
const SLOTS = 14;                       // most leaves that can be away at once

function makeSky() {
  const between = (a, b) => a + (b - a) * Math.random(), CUT = [0, .14, .5, .74, 1];
  let start, secs, mood, lost, event, next, lean, leanV, flutter, rain, fold, dance, rested, before, habit = '';
  function roll() {
    secs = CHANCE.seasons.map(s => s * between(1 - CHANCE.uneven, 1 + CHANCE.uneven));
    // how red the autumn is, whether buds open from the root up or anywhere, how early leaves let go, how much it snows
    mood = { red: between(.3, .9), order: Math.random(), early: between(-.03, .035), snow: between(.12, 1) };
  }
  function reset(from) {
    start = from; roll(); lost = []; event = null; next = from - GROW.rest + between(...CHANCE.first);
    lean = leanV = flutter = rain = dance = rested = before = 0;
    fold = { x: 0, y: 0, r: 1, v: 0, at: -99 };
  }
  function yearAt(t) {
    let u = t - start;
    if (u < 0) return 0;
    for (let i = 0; i < 4; i++) { if (u < secs[i]) return CUT[i] + (CUT[i + 1] - CUT[i]) * u / secs[i]; u -= secs[i]; }
    return Math.min(.13, u * .008);
  }
  const leafy = y => y < .23 || y > .98;
  // Lets some leaves go. They grow back in a while, or next spring if the year is too far along.
  function lose(some, time, reach, wait) {
    for (const s of some) {
      if (lost.length >= SLOTS || lost.some(l => l.seed === s.seed)) continue;
      const t = time + wait(), back = t + between(7, 10), late = yearAt(back + 9);
      lost.push({ seed: s.seed, t, back: late < .24 ? back : 1e6, reach: reach() });
    }
  }
  const mix = a => [...a].sort(() => Math.random() - .5);
  // Starts something now. strength 0 to 1 is only for gusts.
  function begin(kind, time, shapes, strength = Math.random() ** 1.6) {
    const length = { gust: between(3, 5), rain: between(9, 14), open: 10, dance: 7 }[kind];
    event = { kind, t: time, length, side: Math.random() < .5 ? -1 : 1, strength: habit === 'fluff' ? Math.max(.6, strength) : strength, beat: between(3, 5) };
    next = time + length + between(...CHANCE.quiet);
    if (kind !== 'gust' || !leafy(yearAt(time))) return;
    const s = event.strength, some = habit === 'fluff' ? shapes.length * .8 : s > .4 ? Math.min(1 + s * 5, 1 + shapes.length * .3) : Math.random() < .4 ? 1 : 0;
    lose(mix(shapes).slice(0, Math.round(some)), time, () => event.side * between(260, 560), () => length * between(.25, .65));
  }
  function tick(dt, time, shapes) {
    while (time - start >= secs[0] + secs[1] + secs[2] + secs[3]) { start += secs[0] + secs[1] + secs[2] + secs[3]; roll(); }
    const y = yearAt(time);
    if (before < .74 && y >= .74) lost = [];                    // spring brings everything back
    before = y; lost = lost.filter(l => time < l.back + 9);
    if (event && time > event.t + event.length) event = null;
    if (!event && time > next) {
      const own = { brief: 'open', dance: 'dance' }[habit];
      begin(own && Math.random() < .5 ? own : (y < .28 || y > .8) && Math.random() < CHANCE.rain ? 'rain' : 'gust', time, shapes);
    }
    const is = k => event && event.kind === k, u = event ? (time - event.t) / event.length : 0, ease = (v, to, s) => v + (to - v) * Math.min(1, dt / s);
    // the plant leans into the gust, springs back past upright, and settles
    const push = is('gust') ? Math.sin(Math.PI * u) ** .8 * (.8 + .2 * Math.sin(time * event.beat)) * (.12 + .88 * event.strength) : 0;
    leanV += ((push && push * event.side * CHANCE.gust - lean) * 15 - leanV * 2.6) * dt; lean += leanV * dt;
    flutter = ease(flutter, push, .25); rain = ease(rain, is('rain') && u < .8 ? 1 : 0, 1.1); dance = ease(dance, is('dance') && u < .85 ? 1 : 0, .8);
    if (habit === 'shy') fold.v = time - fold.at < 3 ? ease(fold.v, 1, .18) : ease(fold.v, 0, 2.2);
    if (habit === 'brief') { fold.r = 1e5; fold.v = ease(fold.v, is('open') && u < .9 || time < start + 5 ? 0 : 1, 1.6); }
  }
  // A tap at x, y. Only two kinds of plant answer it.
  function tap(x, y, time, shapes) {
    const near = shapes.map(s => [Math.hypot(s.x - x, s.y - y), s]).sort((a, b) => a[0] - b[0]);
    if (!near.length || near[0][0] > 110) return;
    if (habit === 'shy') { if (fold.v < .1) { fold.x = x; fold.y = y; } fold.r = 210; fold.at = time; }
    if (habit === 'pop' && time > rested && leafy(yearAt(time))) {
      rested = time + 14; lose(near.filter(n => n[0] < 120).slice(0, 5).map(n => n[1]), time, () => (Math.random() < .5 ? -1 : 1) * between(500, 900), () => Math.random() * .4);
    }
  }
  const still = { lost: new Float32Array(SLOTS * 4), wind: [0, 0], fold: [0, 0, 1, 0], shut: [1, 1], rain: 0, dance: 0, airy: 0, red: .6, order: 0, early: 0, snow: 1 };
  function now() {                      // what the shaders need
    const away = new Float32Array(SLOTS * 4);
    lost.forEach((l, i) => away.set([l.seed, l.t, l.back, l.reach], i * 4));
    return { lost: away, wind: [lean, flutter], fold: [fold.x, fold.y, fold.r, fold.v], shut: habit === 'brief' ? [.42, .5] : [.3, .92],
      rain, dance, airy: habit === 'fluff' ? 1 : 0, ...mood };
  }
  reset(0);
  return { reset, tick, tap, begin, yearAt, now, still, be: h => { habit = HABIT_OF[h] || ''; }, get early() { return start + secs[0] * .35; }, get event() { return event && event.kind; }, get away() { return lost.length; } };
}
