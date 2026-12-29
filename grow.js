// Makes a plant out of the doodle's own lines. No ready-made leaves or berries.
//   1. every line lifts off the paper, in the order it was made
//   2. the longest becomes the stem; the others turn and travel until their lower end meets it
//   3. bends fill in as leaves, closed loops as fruit, broad strokes as long leaves, dots as seeds
//   4. it lives through the year: summer, autumn, winter, spring, and round again
const GROW = {
  trace: 2.6,       // seconds for the lines to lift off the doodle
  travel: 3.6,      // seconds each line takes to find its place
  ripen: 14,        // seconds for closed shapes to take on your colour
  rest: 5,          // seconds the finished plant stays before its first year begins
  wind: 1,          // how far everything sways
  line: 1,          // weight of the stems
  fill: 1,          // strength of the washes inside bends and loops
  belly: 0.3,       // how far a leaf swells to the other side of its bend
};
const LINE = 0, WASH = 1, FRUIT = 2;

function makePlanter(density, blend, calm) {
  const GREEN = density('#6d8a58'), BARK = density('#8a7a5a'), TAU = Math.PI * 2;
  let strokes = [], verts = [], time = 0, busy = 0, stale = false, box = null, span = 1, foot0 = { x: 0, y: 0 }, data = null;
  const STILL = { fx: 0, fy: 0, tx: 0, ty: 0, turn: 0, size: 1, at: 0, dur: 1 };
  let rig = STILL;                   // how the line being built travels: from, to, turn, size, when
  const sky = makeSky();             // wind, rain and the uneven years (chance.js)
  let shapes = [], quiet = false;    // every leaf, fruit and seed, where it ends up
  let shape = null;                  // the bend or loop being built: its centre, a random number, and when it began
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const wrap = a => a - TAU * Math.round(a / TAU);
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // ---- remembering the hand -------------------------------------------------
  function follow(s, r, k) {
    const path = s.path || (s.path = []), last = path[path.length - 1];
    if (last && Math.hypot(s.x - last.x, s.y - last.y) < 4) return;
    path.push({ x: s.x, y: s.y, r, k, v: s.speed });
  }
  function linger(s, k) { (s.pools || (s.pools = [])).push({ x: s.x, y: s.y, k, at: (s.path || []).length }); }
  function finish(s, r, k, paint) {
    strokes.push({ paint, path: s.path || [{ x: s.x, y: s.y, r, k, v: 0 }], pools: s.pools || [] });
    stale = true;
  }
  function clear() { strokes = []; verts = []; shapes = []; time = busy = 0; stale = false; data = null; }

  // ---- reading the lines ----------------------------------------------------
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const meets = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
  const lengthOf = p => p.reduce((n, q, i) => i ? n + far(q, p[i - 1]) : 0, 0);
  function roundness(p) {
    let area = 0;
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; area += a.x * b.y - b.x * a.y; });
    const around = lengthOf([...p, p[0]]);
    return { around, round: around ? Math.abs(area) * TAU / (around * around) : 0 };
  }
  // Splits a line into the shapes it closes and what is left once those are lifted out.
  function read(path) {
    const rest = [], loops = [];
    let from = 0;
    for (const p of path) {
      rest.push(p);
      const n = rest.length;
      for (let j = n - 5; j >= Math.max(from, n - 260); j--) {
        if (!meets(rest[n - 2], p, rest[j], rest[j + 1])) continue;
        const ring = rest.slice(j + 1, n - 1), { around, round } = roundness(ring);
        if (around > 26 && round > .16) {
          loops.push(ring);
          rest.splice(j + 1, n - 2 - j);
          from = Math.max(0, rest.length - 1);
        }
        break;
      }
    }
    const tail = rest.slice(from);
    if (tail.length > 7 && far(tail[0], tail[tail.length - 1]) < Math.max(18, tail[0].r * 1.6) && roundness(tail).round > .4) { loops.push(tail); rest.length = from + 1; }
    return { rest, loops };
  }
  // Runs of the line that keep turning the same way.
  function bends(p) {
    const out = [], n = p.length;
    if (n < 6) return out;
    const head = p.map((_, i) => { const a = p[Math.max(0, i - 2)], b = p[Math.min(n - 1, i + 2)]; return Math.atan2(b.y - a.y, b.x - a.x); });
    let start = 0, turned = 0;
    const close = end => {
      if (Math.abs(turned) > .6 && end - start > 4) {
        const arc = p.slice(start, end + 1);
        if (far(arc[0], arc[arc.length - 1]) > 10) out.push(arc);
      }
      start = end; turned = 0;
    };
    for (let i = 1; i < n; i++) {
      const t = wrap(head[i] - head[i - 1]);
      if ((t * turned < 0 && Math.abs(t) > .012) || Math.abs(turned) > 2.7) close(i - 1);
      turned += t;
    }
    close(n - 1);
    return out;
  }

  // ---- shapes ---------------------------------------------------------------
  // A vertex: x, y, distance from the middle, half width | pigment, birth | seconds to fill, strength, kind, light
  const put = (p, e, hw, k, birth, dur, strong, kind, light = 0) => {
    verts.push(p.x, p.y, e, hw, k[0], k[1], k[2], calm() ? 0 : birth, calm() ? .01 : dur, strong, kind, light,
      shape ? shape.x : p.x, shape ? shape.y : p.y, shape ? shape.seed : 0, shape ? shape.t : birth,
      rig.fx, rig.fy, rig.tx, rig.ty, rig.turn, rig.size, calm() ? -1 : rig.at, calm() ? .01 : rig.dur);
    busy = Math.max(busy, birth + dur + (kind === FRUIT ? GROW.ripen : 0) + .3);
  };
  // A band between two edges; each rib is { x, y, nx, ny, hw, k, t }.
  const about = (pts, t) => { shape = { x: pts.reduce((n, q) => n + q.x, 0) / pts.length, y: pts.reduce((n, q) => n + q.y, 0) / pts.length, seed: Math.random(), t }; shapes.push({ seed: shape.seed, ...spin(shape, rig) }); };
  function band(ribs, dur, strong, kind) {
    if (kind === WASH) about(ribs, ribs[ribs.length >> 1].t);
    const M = 1.6, edge = (r, s) => ({ x: r.x + r.nx * (r.hw + M) * s, y: r.y + r.ny * (r.hw + M) * s });
    for (let i = 1; i < ribs.length; i++) {
      const a = ribs[i - 1], b = ribs[i];
      for (const [r, s] of [[a, -1], [a, 1], [b, -1], [b, -1], [a, 1], [b, 1]])
        put(edge(r, s), (r.hw + M) * s, r.hw, r.k, r.t + (kind === WASH ? (1 - s * r.near) * .35 : 0), dur, strong, kind);
    }
    shape = null;
  }
  const normals = p => p.map((_, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], d = far(a, b) || 1;
    return { nx: -(b.y - a.y) / d, ny: (b.x - a.x) / d };
  });
  function stem(p, width, strong = 1) {
    const n = normals(p), m = p.length - 1;
    band(p.map((q, i) => ({ ...q, ...n[i], hw: width(i / m, q), near: 0 })), .25, strong, LINE);
  }
  function fill(ring, birth, strong, k) {
    const c = ring.reduce((o, q) => ({ x: o.x + q.x / ring.length, y: o.y + q.y / ring.length }), { x: 0, y: 0 }), size = Math.max(4, ring.reduce((n, q) => n + far(q, c), 0) / ring.length);
    about(ring, birth);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], light = q => clamp(((c.x - q.x) + (c.y - q.y)) / size / 1.6, -1, 1);
      put(c, 0, size, k, birth, 1.6, strong, FRUIT, .25);
      put(a, size, size, a.k, birth + .5, 1.6, strong, FRUIT, light(a)); put(b, size, size, b.k, birth + .5, 1.6, strong, FRUIT, light(b));
    });
    shape = null;
  }
  const circle = (c, r, k) => Array.from({ length: 22 }, (_, i) => ({ x: c.x + r * Math.cos(i / 22 * TAU) * (1 + .06 * Math.sin(i * .9 + c.x)), y: c.y + r * Math.sin(i / 22 * TAU), k }));

  // ---- the plant ------------------------------------------------------------
  function soften(p) {
    if (p.length < 5) return p;
    return p.map((q, i) => { if (!i || i === p.length - 1) return q; const a = p[i - 1], b = p[i + 1]; return { ...q, x: (a.x + 2 * q.x + b.x) / 4, y: (a.y + 2 * q.y + b.y) / 4 }; });
  }
  const rad = d => d * Math.PI / 180;
  const spin = (p, m) => { const c = Math.cos(m.turn), n = Math.sin(m.turn), x = (p.x - m.fx) * m.size, y = (p.y - m.fy) * m.size; return { x: m.tx + c * x - n * y, y: m.ty + n * x + c * y }; };

  // area: where on the page the plant should stand (its middle and the room it has)
  function grow(area) {
    stale = false; verts = []; shapes = []; time = busy = 0; rig = STILL;
    const all = strokes.map(s => ({ ...s, path: soften(soften(s.path)), long: lengthOf(s.path) }));
    if (!all.length) return;
    const total = all.reduce((n, s) => n + s.long + 30, 0), pace = GROW.trace / total;
    let clock = .2;
    for (const s of all) {                                       // the same order as the hand
      let run = 0;
      s.path = s.path.map((q, i) => ({ ...q, t: clock + pace * (run += i ? far(q, s.path[i - 1]) : 0) }));
      clock += pace * (s.long + 30);
      Object.assign(s, read(s.path));
      const a = s.path[0], b = s.path[s.path.length - 1];
      s.dot = s.long < 12;
      s.ring = !s.dot && far(a, b) < Math.max(20, a.r * 1.7);
      s.foot = s.ring ? s.path.reduce((m, q) => q.y > m.y ? q : m) : a.y > b.y ? a : b;
      const tip = s.path.reduce((m, q) => far(q, s.foot) > far(m, s.foot) ? q : m);
      s.reach = far(tip, s.foot); s.lean = s.dot ? -Math.PI / 2 : Math.atan2(tip.y - s.foot.y, tip.x - s.foot.x);
      s.mid = s.path.reduce((n, q) => n + q.x, 0) / s.path.length;
    }
    data = notice(all);
    const stalks = arrange(all, area);
    all.forEach(s => paintLine(s));
    rig = STILL;
    for (const k of stalks) stem(k, u => GROW.line * (1.35 - .5 * u), .8);
    span = Math.max(...all.map(s => s.move.at + s.move.dur)) + 2;
    sky.reset(span + GROW.rest);
  }

  // Where every line goes. Worked out around a root at 0,0, then fitted to the page.
  function arrange(all, area) {
    const stalks = [], fair = s => s.reach * Math.min(1, 1.9 * s.reach / s.long);
    const open = all.filter(s => !s.ring && !s.dot).sort((a, b) => fair(b) - fair(a));   // long, and not too tangled
    let main = open[0] && open[0].reach > Math.max(70, 20 * Math.min(12, all.length)) && (all.length < 3 || open[0].long < 2.3 * open[0].reach) ? open[0] : null, spine;
    const settle = (s, x, y, angle, size) => {
      s.to = angle;
      s.move = { fx: s.foot.x, fy: s.foot.y, tx: x, ty: y, turn: s.dot ? 0 : wrap(angle - s.lean), size };
      s.set = s.path.map(q => ({ ...q, ...spin(q, s.move) }));
      if (s.foot !== s.path[0] && !s.ring) s.set.reverse();      // from the foot outward
      return s;
    };
    if (main) spine = settle(main, 0, 0, -Math.PI / 2 + wrap(main.lean + Math.PI / 2) * .16, 1);
    else {                                                       // nothing straight enough to stand up: lend them a stem
      const k = blend([BARK, all[0].path[0].k], .4), big = Math.max(...all.map(s => s.reach)), tall = Math.max(130 + 16 * Math.min(10, all.length), big * 1.5);
      const pts = Array.from({ length: 24 }, (_, i) => ({ x: Math.sin(i / 23 * 4.2) * tall * .045, y: -tall * i / 23, k }));
      stalks.push(pts);
      spine = { set: pts, to: -Math.PI / 2, reach: tall, mid: all.reduce((n, s) => n + s.mid, 0) / all.length };
    }
    const rest = all.filter(s => s !== main).sort((a, b) => b.reach - a.reach);
    const first = rest.slice(0, 8).sort((a, b) => b.foot.y - a.foot.y), later = rest.slice(8);
    let tilt = 0;
    const join = (s, host, u, angle, most) => {
      const p = host.set[clamp(Math.round(u * (host.set.length - 1)), 0, host.set.length - 1)], size = s.dot ? 1 : Math.min(1, most / Math.max(1, s.reach));
      if (!s.ring && !s.dot) return settle(s, p.x, p.y, angle, size);
      const d = s.dot ? 24 : 34 + s.reach * size * .5, x = p.x + Math.cos(angle) * d, y = p.y + Math.sin(angle) * d;
      const k = blend([BARK, s.path[0].k], .4), bow = d * .16 * (Math.cos(angle) < 0 ? -1 : 1), stalk = [];
      for (let i = 0; i <= 10; i++) { const v = i / 10, b = Math.sin(v * Math.PI) * bow; stalk.push({ x: p.x + (x - p.x) * v + Math.sin(angle) * -b, y: p.y + (y - p.y) * v + Math.cos(angle) * b, k }); }
      stalk.owner = s; stalks.push(stalk);
      return settle(s, x, y, angle, size);
    };
    first.forEach((s, i) => {
      const u = first.length === 1 ? .62 : .2 + (main ? .7 : .8) * i / (first.length - 1);
      let side = s.mid < spine.mid ? -1 : 1;                      // drawn on the left, joins on the left
      if (Math.abs(tilt + side) > 1) side = -side;
      tilt += side;
      join(s, spine, u, -Math.PI / 2 + side * rad(i === first.length - 1 && !main ? 8 : 80 - 36 * u), spine.reach * (.62 - .24 * u) * (first.length > 5 ? .88 : 1));
    });
    later.forEach((s, i) => {
      const host = first[i % first.length], n = Math.floor(i / first.length), side = (i + n) % 2 ? 1 : -1;
      join(s, host.dot ? spine : host, clamp(.35 + .22 * (n % 4), 0, 1), host.to + side * rad(48), host.dot ? 60 : Math.max(40, host.reach * host.move.size * .6));
    });

    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (const s of all) for (const q of s.set) {
      const pad = s.dot || q.r > 24 ? q.r * .8 * s.move.size : 4;
      x0 = Math.min(x0, q.x - pad); x1 = Math.max(x1, q.x + pad); y0 = Math.min(y0, q.y - pad); y1 = Math.max(y1, q.y + pad);
    }
    data.tall = (y1 - y0) / Math.max(1, x1 - x0);
    const narrow = innerWidth < 760, room = narrow ? innerWidth - 142 : innerWidth * .74;
    const { x: midX, y: midY, w: wide, h: tall } = area || { x: narrow ? 14 + room / 2 : innerWidth / 2, y: innerHeight * .46, w: room, h: innerHeight * .7 };
    const fit = Math.min(1.9, wide / Math.max(1, x1 - x0), tall / Math.max(1, y1 - y0));
    const ox = midX - fit * (x0 + x1) / 2, oy = midY - fit * (y0 + y1) / 2;
    foot0 = { x: ox, y: oy + fit * Math.max(0, y1 * .5) };
    box = { x: ox + x0 * fit, y: oy + y0 * fit, w: (x1 - x0) * fit, h: (y1 - y0) * fit };
    const queue = [main, ...first, ...later].filter(Boolean), step = Math.min(.42, 3 / queue.length);
    queue.forEach((s, i) => Object.assign(s.move, { tx: ox + s.move.tx * fit, ty: oy + s.move.ty * fit, size: s.move.size * fit, at: GROW.trace + .5 + i * step, dur: GROW.travel }));
    return stalks.map(k => {
      const t = k.owner ? k.owner.move.at + GROW.travel * .62 : GROW.trace;
      return k.map((q, i) => ({ ...q, x: ox + q.x * fit, y: oy + q.y * fit, t: t + i / k.length }));
    });
  }

  function paintLine(s) {
    const p = s.path, here = s.move.at + s.move.dur * .86, late = q => here + 1.3 * p.indexOf(q) / p.length;
    rig = s.move;
    const thin = 1 / Math.max(.45, Math.min(1.3, s.move.size));   // small copies keep a visible line
    if (s.dot) { fill(circle(p[0], clamp(p[0].r * .8, 4, 15), p[0].k), p[0].t, .8 * GROW.fill, p[0].k); return; }
    const broad = p[0].r > 24;
    if (broad) {                                                 // one leaf, lying along the whole stroke
      const n = normals(p), m = p.length - 1;
      band(p.map((q, i) => ({ ...q, ...n[i], hw: 1 + q.r * .8 * Math.sin(Math.PI * Math.pow(i / m, .8)) ** .75, near: 0, t: here + i / m })), 1.8, .42 * GROW.fill, WASH);
    }
    stem(p, (u, q) => thin * GROW.line * (q.r < 6 ? 1 : 1.75) * (1.3 - .7 * q.v) * (.4 + .6 * Math.sqrt(Math.sin(Math.PI * clamp(u, .02, .98)))));
    s.loops.forEach((ring, i) => {
      const size = roundness(ring).around / TAU;
      fill(ring, here + .2 + i * Math.min(.25, 2 / s.loops.length), clamp(.72 - size / 170, .28, .62) * GROW.fill, ring[ring.length >> 1].k);
    });
    if (!broad) for (const arc of bends(s.rest)) {
      // one edge is the line itself; the other is its softer reflection across the opening
      const a = arc[0], b = arc[arc.length - 1], m = arc.length - 1, begin = late(arc[m >> 1]);
      const ribs = arc.map((q, i) => {
        const u = i / m, c = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, ox = c.x - GROW.belly * (q.x - c.x), oy = c.y - GROW.belly * (q.y - c.y);
        const d = Math.hypot(q.x - ox, q.y - oy) || 1;
        return { x: (q.x + ox) / 2, y: (q.y + oy) / 2, nx: (q.x - ox) / d, ny: (q.y - oy) / d, hw: d / 2, near: 1, k: blend([q.k, GREEN], .3 + .25 * u), t: begin + u * .5 };
      });
      band(ribs, 1.7, clamp(.62 - lengthOf(arc) / 900, .3, .58) * GROW.fill, WASH);
    }
    for (const q of s.pools) fill(circle(q, clamp((p[0].r || 8) * .75, 6, 24), q.k), here + .6, .95 * GROW.fill, q.k);
  }

  // Plain facts about how the doodle was made, for words.js. No guesses about feelings.
  function notice(all) {
    const visits = new Map(), lines = all.filter(s => !s.dot), pts = all.flatMap(s => s.path);
    let corners = 0, bent = 0, speed = 0, n = 0;
    all.forEach((s, id) => {
      const seen = new Set();
      for (const q of s.path) seen.add(Math.floor(q.x / 26) + ',' + Math.floor(q.y / 26));
      for (const c of seen) visits.set(c, (visits.get(c) || 0) + 1);
      if (!s.dot) { bent += bends(s.rest).length; for (const q of s.path) { speed += q.v; n++; } }
      for (let i = 4, wait = 0; i < s.path.length - 4; i++) {
        const a = s.path[i - 4], b = s.path[i], c = s.path[i + 4];
        if (i > wait && Math.abs(wrap(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x))) > 1.7) { corners++; wait = i + 6; }
      }
    });
    const ink = [0, 0, 0, 0, 0];
    for (const s of all) ink[s.paint] += s.long + 10;
    const xs = pts.map(q => q.x), ys = pts.map(q => q.y), reach = a => a.reduce((m, v) => Math.max(m, v), -1e9) - a.reduce((m, v) => Math.min(m, v), 1e9);
    return {
      strokes: all.length, dots: all.length - lines.length, circles: all.reduce((m, s) => m + s.loops.length, 0), corners, bends: bent,
      pauses: all.reduce((m, s) => m + s.pools.length, 0), longest: Math.max(...all.map(s => s.long)), speed: n ? speed / n : .3,
      colours: new Set(all.map(s => s.paint)).size, room: reach(xs) * reach(ys) / (innerWidth * innerHeight),
      flavour: ink.indexOf(Math.max(...ink)),
      again: [...visits.values()].filter(v => v > 1).length / visits.size, seed: Math.round(pts.reduce((m, q) => m + q.x + q.y, 0)),
    };
  }
  return { follow, linger, finish, clear, grow, tick: dt => { time += dt; if (!calm() && verts.length) sky.tick(dt, time, shapes); }, alive: () => verts.length > 0 && (time < busy || !calm()), get span() { return span; }, get data() { return data; }, get box() { return box; },
    // a plant from the book: its lines, then straight to early summer, or back to the first moment
    load(lines) { strokes = lines.filter(s => s.paint >= 0); }, skip() { sky.reset(span + GROW.rest); time = sky.early; }, replay() { time = 0; sky.reset(span + GROW.rest); },
    be: sky.be, tap(x, y) { if (!calm() && time > span) sky.tap(x, y, time, shapes); }, begin: (kind, strength) => sky.begin(kind, time, shapes, strength),
    get sky() { return quiet || calm() || !verts.length ? sky.still : sky.now(); },
    // shows the plant as it is in full summer, just long enough to take its picture
    summer(draw) { const was = time; time = span + GROW.rest; quiet = true; draw(); time = was; quiet = false; },
    get year() { return calm() || quiet || !verts.length ? 0 : sky.yearAt(time); }, get foot() { return foot0; },
    get parts() { return verts; }, get time() { return time; }, get stale() { return stale; }, get empty() { return !strokes.length; } };
}

// ---- how it is painted -------------------------------------------------------
const PART_V = `
layout(location=0) in vec4 at; layout(location=1) in vec4 tint; layout(location=2) in vec4 how; layout(location=3) in vec4 whole;
layout(location=4) in vec4 way; layout(location=5) in vec4 trip;  // from, to | turn, size, when, how long
uniform vec2 win,foot; uniform vec3 from;   // from: where the doodle lies, and its scale
uniform vec4 lost[14],fold; uniform vec2 gale,shut; uniform float rain,dance,airy,order,early;   // see chance.js
uniform float time,span,wind,year; uniform vec3 air;   // air: how much autumn, winter, spring
out vec2 e; out vec4 k; out vec2 w; flat out float kind; out float light,stay,turning,fresh;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
void main(){
  bool filled=how.z>.5; stay=1.; turning=0.; fresh=0.; float loft=1.;
  // travel: loosen, turn, and drift to where the line belongs
  float m=clamp((time-trip.z)/trip.w,0.,1.); m=m*m*m*(m*(m*6.-15.)+10.);
  float loose=4.*m*(1.-m), before=smoothstep(trip.z-1.6,trip.z,time)*(1.-m);
  float a=trip.x*m+(.05*before+.12*loose)*sin(time*1.7+way.x*.02);
  mat2 R=rot(a)*mix(from.z,trip.y,m);
  vec2 base=mix(way.xy*from.z+from.xy,way.zw,m)+loose*vec2(sin(way.x*.03)*26.,-34.);
  vec2 p=base+R*(at.xy-way.xy), c=base+R*(whole.xy-way.xy), home=p;
  float grown=mix(from.z,trip.y,m); e=at.zw*grown;
  k=tint; w=how.xy; kind=how.z; light=how.w;

  // the year, shared by everything: 0 summer, .14 autumn, .5 winter, .74 spring, then round again
  float dice=fract(whole.z*7.31), tossed=0., high=clamp((foot.y-home.y)/420.,0.,1.6);
  if(filled&&dance>.01)p=c+rot(dance*.55*sin(time*2.7+whole.z*30.))*(p-c);
  vec2 whole_=p;
  if(filled&&year<.74){
    float t0=.27+.15*dice+early, fall=smoothstep(t0,t0+.13,year), down=fall*fall;
    float ground=max(foot.y,c.y+34.)+4.+dice*24.;
    vec2 q=rot((whole.z-.5)*5.*fall+sin(year*150.+whole.z*6.)*.4*fall*(1.-fall)*2.)*(p-c)*mix(1.,.72,fall);
    q.y*=mix(1.,.42,smoothstep(.75,1.,fall));                     // lies flat once it lands
    vec2 to=vec2(c.x+(whole.z-.5)*190.+sin(year*70.+whole.z*9.)*46.*fall*(1.-fall)*2.,mix(c.y,ground,down));
    p=vec2(mix(c.x,to.x,fall),to.y)+q;
    turning=smoothstep(.13+.08*dice,.24+.08*dice,year);
    stay=1.-smoothstep(.6,.72,year);                             // slowly covered by the snow
    loft=1.-fall; tossed=4.*fall*(1.-fall);
  }else if(filled){
    float b0=.76+.1*mix(clamp(high,0.,1.),fract(whole.z*3.77),order)+.03*dice, open=smoothstep(b0,b0+.11,year);   // buds from the root upward
    p=c+(p-c)*mix(.12,1.,open); stay=smoothstep(b0-.01,b0+.05,year);
    fresh=1.-smoothstep(b0+.07,1.,year);
  }

  // leaves the wind has taken, and the new ones that come after
  if(filled)for(int i=0;i<14;i++){
    if(lost[i].y<=0.||time<lost[i].y||abs(lost[i].x-whole.z)>1e-6)continue;
    float back=lost[i].z, u=(time-lost[i].y)/5.;
    if(time<back){
      float s=min(u,1.), rise=airy>.5?-190.*s-30.*sin(s*7.):-58.*sin(min(s*4.,3.1416))+230.*s*s;
      p=c+rot((dice-.5)*13.*s)*(whole_-c)*mix(1.,.72,s)+vec2(lost[i].w*(.45*s+.55*s*s)+sin(s*11.+whole.z*40.)*24.*s,rise);
      stay=1.-smoothstep(.62,1.,s); loft=max(0.,1.-s*4.);
    }else{
      p=c+(whole_-c)*mix(.1,1.,smoothstep(back,back+4.5,time)); stay=smoothstep(back,back+1.2,time);
      fresh=1.-smoothstep(back+2.,back+9.,time);
    }
  }
  // folding leaves
  float shutting=fold.w*smoothstep(fold.z,fold.z*.45,distance(filled?c:home,fold.xy));
  if(filled)p=c+(p-c)*mix(vec2(1),shut,shutting);

  // wind: strongest in autumn, almost still in winter. Bare branches hang a little lower.
  float gust=wind*smoothstep(span-2.,span+3.,time)*pow(high,1.3)*(1.+1.1*air.x-.75*air.y);
  p+=loft*gust*vec2(sin(time*.62+home.y*.007+home.x*.003)*17.+sin(time*1.1+home.x*.011)*6.,sin(time*.8+home.x*.008)*7.);
  float up=loft*pow(high,1.3);
  p+=up*vec2(gale.x+gale.y*sin(time*8.5+home.y*.03+whole.z*20.)*5.,abs(gale.x)*.17); p.x+=tossed*gale.x*2.2;
  if(filled)p.y+=loft*rain*8.*pow(max(0.,sin(time*2.2+whole.z*60.)),14.);          // a drop lands, the leaf nods
  p+=loft*vec2((foot.x-home.x)*.05,17.*high)*air.y*high;
  gl_Position=vec4(p.x/win.x*2.-1.,1.-p.y/win.y*2.,0,1);
}`;
const PART_F = `
in vec2 e; in vec4 k; in vec2 w; flat in float kind; in float light,stay,turning,fresh;
uniform sampler2D paper; uniform vec2 view; uniform float ratio,grain,time,ripen,vis,red; uniform bool lifting; uniform vec3 air; out vec4 o;
void main(){
  vec2 uv=vec2(gl_FragCoord.x,view.y-gl_FragCoord.y)*ratio/vec2(textureSize(paper,0));
  vec2 h=texture(paper,uv).rg; float rough=(h.g-.5)*1.6+(h.r-.5)*.9;
  float g=clamp((time-k.w-(h.g-.5)*w.x*.5)/w.x,0.,1.), d=abs(e.x), hw=max(e.y,.3), cover, lift=.15; vec3 c=k.rgb;
  if(kind<.5){                                  // a line
    cover=smoothstep(hw+.65,hw-.65,d+rough*.35)*w.y*g; c*=1.15;
  }else if(kind<1.5){                           // the space inside a bend
    cover=smoothstep(hw+.7,hw-.9,d+rough*.9)*smoothstep(0.,1.,g);
    float rim=smoothstep(4.5,.5,hw-d);
    c*=w.y*(.72+.3*(e.x/hw)+.75*rim+(h.g-.5)*.9);
    c*=1.-.3*smoothstep(1.6,.2,d)*smoothstep(5.,12.,hw);   // the faintest rib
  }else{                                        // a closed shape
    cover=smoothstep(0.,1.,g);
    float age=clamp((time-k.w-w.x)/ripen,0.,1.);
    c=mix(c,vec3(.62,.36,1.),.7*(1.-smoothstep(0.,1.,age*1.3-.3*h.g)));
    c*=w.y*(1.+.55*smoothstep(5.,0.,hw-d)-.4*light+(h.g-.5)*.8);
    lift=.1;
  }
  float grey=dot(c,vec3(.33)); // leaves dry to ochre, some to rust, and come back a fresh green
  c=mix(c,mix(vec3(.14,.5,1.5),vec3(.2,.95,1.45),step(red,fract(light*3.7+w.x*9.1+w.y*13.7)))*(grey/.62),turning*.88);
  c=mix(c,vec3(.62,.22,1.15)*(grey/.66),fresh*.85);
  if(kind<.5){                                  // the lines keep the year too
    c=mix(c,vec3(.5,.85,1.15)*(grey/.8),air.x*.55);
    c=mix(c,vec3(.8,.84,.8)*(grey/.82),air.y*.8)*(1.-.22*air.y);
    c=mix(c,vec3(.85,.42,1.05)*(grey/.75),air.z*.6);
  }
  cover*=stay;
  o=lifting?vec4(.929,.914,.871,min(cover,1.)*lift*vis):vec4(exp(-ink(max(c,0.)*(kind<.5?1.2:.92)*cover*vis,h,grain)),1);
}`;
