// The plant book. Every plant that finishes growing is pressed into it, with its doodle, name, note and date.
// Pages are kept in this browser (IndexedDB) and are never sent anywhere.
function makeBook(theatre) {
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- keeping pages ----------------------------------------------------------
  let pages = [], safe = true;                   // safe: the browser is really storing them
  const opened = new Promise((yes, no) => {
    const ask = indexedDB.open('shanhushu', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore('pages', { keyPath: 'id' });
    ask.onsuccess = () => yes(ask.result);
    ask.onerror = () => no(ask.error);
  });
  const store = async (mode, act) => {
    const db = await opened;
    return new Promise((yes, no) => {
      const job = db.transaction('pages', mode), ask = act(job.objectStore('pages'));
      job.oncomplete = () => yes(ask.result);
      job.onerror = job.onabort = () => no(job.error);
    });
  };
  const sort = () => pages.sort((a, b) => a.date - b.date);
  async function load() {
    try {
      const kept = await store('readonly', s => s.getAll()), ids = new Set(kept.map(p => p.id));
      pages = [...kept, ...pages.filter(p => p.unsaved && !ids.has(p.id))]; sort();
    } catch { safe = false; }
    ribbon();
  }
  const blob = c => new Promise(yes => c.toBlob(yes, 'image/jpeg', .9));
  async function keep(page, doodle, plant) {
    [page.doodle, page.plant] = await Promise.all([blob(doodle), blob(plant)]);
    try { await store('readwrite', s => s.put(page)); } catch { safe = false; page.unsaved = true; }
    forget(page.id);
    pages = [...pages.filter(p => p.id !== page.id), page]; sort();
    ribbon();
    if (!still()) button.animate([{ transform: 'none' }, { transform: 'translateY(-7px) rotate(-6deg)' }, { transform: 'none' }], { duration: 900, easing: 'ease-in-out' });
  }
  const urls = new Map();                        // pictures already opened, by page
  const picture = (p, side) => { const k = p.id + side; if (!urls.has(k)) urls.set(k, URL.createObjectURL(p[side])); return urls.get(k); };
  const forget = id => { for (const k of [id + 'doodle', id + 'plant']) if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } };

  // ---- dates --------------------------------------------------------------------
  const two = n => String(n).padStart(2, '0');
  const day = t => { const d = new Date(t); return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`; };
  const hour = t => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

  // ---- the book on screen -------------------------------------------------------
  const button = document.getElementById('open'), book = document.getElementById('book');
  const spread = book.querySelector('.pages'), index = book.querySelector('.index'), warn = book.querySelector('.warn');
  const [prev, toIndex, tear, shut, next] = book.querySelectorAll('.tools button'), save = document.getElementById('save'), credit = document.getElementById('credit');
  let at = 0, turning = false, sure = 0;
  const ribbon = () => { document.body.classList.toggle('kept', pages.length > 0); };

  // Names and last lines come from the plant list, so pages follow when it changes. The very first names stay in p.was.
  function rename(p) {
    const plant = p.kin && plantNamed(p.kin) || speak(theatre.facts(p), met(p.id)).plant, fronts = frontsOf(plant), front = frontOf(p);
    const earlier = pages.slice(0, pages.indexOf(p)).map(frontOf), keep = p.real && fronts.includes(front) && !earlier.includes(front), taken = used(p.id);
    const name = keep ? p.words[0] : (fronts.find(w => !taken.has(w)) || fronts[0]) + '的' + plant[0];
    if (p.real && p.words[0] === name && p.words[2] === plant[6]) return;
    if (!p.real) p.was = p.words;
    p.words = [name, p.words[1], plant[6]]; p.kin = plant[1]; p.real = true;
    if (!p.unsaved) store('readwrite', s => s.put(p)).catch(() => {});
  }
  const frontOf = p => p.words[0].split('的')[0], used = id => new Set(pages.filter(q => q.id !== id).map(frontOf));
  const met = id => new Set(pages.filter(q => q.id !== id && q.kin).map(q => q.kin));
  // The paper, weather and plant are one live picture lying under both pages; the leaves carry the rest.
  const stage = el('canvas', 'stage');
  function leaf(p, side, under) {                // under: a frozen piece of the live picture, for turning pages
    const n = el('div', 'leaf ' + side);
    if (under) n.append(under);
    if (side === 'doodle') {
      const img = el('img'); img.src = picture(p, side); img.alt = '涂鸦'; img.title = '再画一遍'; img.draggable = false;
      const d = el('time', '', day(p.date) + '\u2002' + hour(p.date)); d.dateTime = new Date(p.date).toISOString();
      n.append(img, d);
    } else {
      const w = el('div', 'words'); w.append(el('h2', '', p.words[0]), el('p', '', p.words[1]), el('p', '', p.words[2]));
      n.append(w);
      const r = plantNamed(p.kin), k = el('div', 'kin');
      nameIt(w.firstChild, p.words[0], r); nameIt(k, r[1], r); k.append(r[2]); n.append(k);
    }
    n.append(el('small', '', String(pages.indexOf(p) * 2 + (side === 'plant' ? 2 : 1))));
    return n;
  }
  const where = side => { const n = spread.querySelector(':scope > .leaf.' + side); return { x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight }; };
  function cut(r) {                              // copies one page out of the live picture
    const c = el('canvas', 'stage'), k = stage.width / spread.clientWidth;
    c.width = Math.round(r.w * k); c.height = Math.round(r.h * k);
    c.getContext('2d').drawImage(stage, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, c.width, c.height);
    return c;
  }
  function plantAt(r, grown) { theatre.set(pages[at], spread.clientWidth, spread.clientHeight, { x: r.x + r.w * .39, y: r.y + r.h * .44, w: r.w * .58, h: r.h * .74 }, grown); theatre.draw(stage); }
  // The clean sheet the doodle is painted on again, lying exactly over the kept picture.
  function clean(img) {
    const c = el('canvas', 'again'), g = c.getContext('2d');
    c.width = img.naturalWidth; c.height = img.naturalHeight; g.fillStyle = '#ede9de'; g.fillRect(0, 0, c.width, c.height);
    return c;
  }
  const decoded = async p => { const i = new Image(); i.src = picture(p, 'doodle'); await i.decode().catch(() => {}); return i; };
  // Every page starts as bare paper with its date. The doodle paints itself, the plant grows, and the words come last.
  function begin(c, fade) {
    const img = spread.querySelector('.doodle img'), words = spread.querySelector('.leaf.plant'), r = where('doodle');
    words.classList.add('untold');
    theatre.play([r.x + img.offsetLeft - img.offsetWidth / 2, r.y + img.offsetTop - img.offsetHeight / 2, img.offsetWidth / pages[at].size[0]], pages[at], c, () => words.classList.remove('untold'), fade);
  }
  let turn = 0;
  async function lay(landed, grown = still()) {
    calm(); theatre.stop();
    prev.disabled = at === 0; next.disabled = at === pages.length - 1;
    const me = ++turn, p = pages[at], ready = landed ? null : await decoded(p);
    if (me !== turn || !book.open || !index.hidden) return;
    if (landed) for (const n of landed) { n.classList.remove('back'); n.querySelector('.stage').remove(); }
    const leaves = landed || [leaf(p, 'doodle'), leaf(p, 'plant')];
    if (!landed && !grown) { leaves[0].querySelector('img').after(clean(ready)); leaves[1].classList.add('untold'); }
    spread.replaceChildren(stage, ...leaves);
    if (!landed) plantAt(where('plant'), grown);
    if (!grown) begin(spread.querySelector('.again'));
    theatre.run(stage);
  }
  function regrow() {
    const img = spread.querySelector('.doodle img');
    if (turning || !img || still()) return;
    const c = clean(img); c.style.opacity = 0; spread.querySelectorAll('.again').forEach(n => n.remove()); theatre.drop(); img.after(c);
    begin(c, true);
  }
  // Turns one sheet over the spine. On a narrow screen the pages simply change.
  async function go(step) {
    const to = at + step;
    if (turning || to < 0 || to >= pages.length || !index.hidden) return;
    if (still() || innerWidth < 760) { at = to; await lay(); spread.parentNode.scrollTop = 0; if (!still()) spread.animate([{ opacity: 0 }, { opacity: 1 }], 350); return; }
    turning = true;
    const ready = await decoded(pages[to]);
    if (!book.open) { turning = false; return; }
    turn++; theatre.stop(true);
    const L = where('doodle'), R = where('plant'), wide = spread.clientWidth;
    const was = ['doodle', 'plant'].map(k => spread.querySelector(':scope > .leaf.' + k));
    was[0].prepend(cut(L)); was[1].prepend(cut(R));   // the page as it is right now, even half painted
    at = to; plantAt(R);
    const fresh = [leaf(pages[at], 'doodle', cut(L)), leaf(pages[at], 'plant', cut(R))];
    fresh[0].querySelector('img').after(clean(ready)); fresh[1].classList.add('untold');
    const sheet = el('div', 'sheet ' + (step > 0 ? 'right' : 'left'));
    sheet.append(...(step > 0 ? [was[1], fresh[0]] : [was[0], fresh[1]]));
    sheet.children[1].classList.add('back');
    spread.replaceChildren(...(step > 0 ? [was[0], fresh[1]] : [fresh[0], was[1]]), sheet);
    await sheet.animate([{ transform: 'rotateY(0)' }, { transform: `rotateY(${step > 0 ? -180 : 180}deg)` }], { duration: 950, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'forwards' }).finished.catch(() => {});
    turning = false;
    if (book.open) lay(spread.clientWidth === wide ? fresh : undefined);
  }
  // A title on two lines, broken after 的, so no character is ever left alone and the dates line up.
  function titled(t) {
    const b = el('b'), i = t.indexOf('的') + 1;
    b.append(el('em', '', t.slice(0, i)), el('em', '', t.slice(i)));
    return b;
  }
  function contents(on) {
    calm(); index.hidden = !on; spread.parentNode.hidden = on; prev.hidden = next.hidden = save.hidden = tear.hidden = on; credit.hidden = !on;
    toIndex.textContent = on ? '植物日记' : '目录';
    if (!on) return;
    theatre.stop();
    index.replaceChildren(...pages.map((p, i) => {
      const b = el('button'), img = el('img'); b.type = 'button'; img.src = picture(p, 'plant'); img.alt = ''; img.loading = 'lazy';
      b.append(img, titled(p.words[0]), el('span', '', day(p.date)));
      b.addEventListener('click', () => { at = i; contents(false); lay(); });
      return b;
    }));
  }
  function calm() { clearTimeout(sure); sure = 0; tear.textContent = '撕掉'; }

  async function open() {
    await load();
    if (!pages.length || book.open) return;
    pages.forEach(rename);
    at = pages.length - 1;
    warn.hidden = safe;
    document.body.classList.add('reading');
    book.showModal(); book.focus();
    contents(false); lay();
  }
  button.addEventListener('click', open);
  function close() {
    if (book.open) book.close();
    if (!document.body.classList.contains('reading')) return;
    calm(); theatre.stop(); document.body.classList.remove('reading'); dispatchEvent(new Event('bookclosed'));
  }
  shut.addEventListener('click', close);
  book.addEventListener('close', close);         // Escape comes this way
  toIndex.addEventListener('click', () => { if (turning) return; const on = index.hidden; contents(on); if (!on) lay(); });
  addEventListener('resize', () => { if (book.open && index.hidden && !turning) lay(undefined, true); });
  tear.addEventListener('click', async () => {
    if (turning) return;
    if (!sure) { tear.textContent = '真的撕掉？'; sure = setTimeout(calm, 3000); return; }
    calm();
    const p = pages[at];
    try { if (!p.unsaved) await store('readwrite', s => s.delete(p.id)); } catch { warn.hidden = false; return; }
    forget(p.id); pages = pages.filter(q => q !== p); ribbon();
    if (!pages.length) { close(); return; }
    at = Math.min(at, pages.length - 1); lay();
  });
  prev.addEventListener('click', () => go(-1)); next.addEventListener('click', () => go(1));
  save.addEventListener('click', () => { if (!turning) download(pages[at]); });
  book.addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Enter' && e.target === book) { if (theatre.busy) theatre.finish(); else regrow(); } });
  // while a page is playing, a tap skips to the end. After that: tap the doodle to watch it again; the right page for the next one, the left for the one before; or swipe
  let from = null;
  spread.addEventListener('pointerdown', e => {
    const r = spread.getBoundingClientRect(); theatre.tap(e.clientX - r.left, e.clientY - r.top);
    from = { x: e.clientX, y: e.clientY };
  });
  spread.addEventListener('pointerup', e => {
    if (!from || e.target.closest('a')) { from = null; return; }
    const dx = e.clientX - from.x, dy = e.clientY - from.y; from = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
    else if (Math.hypot(dx, dy) < 8 && theatre.busy) theatre.finish();
    else if (Math.hypot(dx, dy) < 8 && e.target.matches('.doodle img')) regrow();
    else if (Math.hypot(dx, dy) < 8) go(e.clientX > innerWidth / 2 ? 1 : -1);
  });
  spread.addEventListener('pointercancel', () => { from = null; });

  // ---- one spread as a picture --------------------------------------------------
  async function compose(p) {
    const c = el('canvas'), g = c.getContext('2d'), W = c.width = 2000, H = c.height = 1250, FONT = '"Kaiti SC","STKaiti","KaiTi",serif';
    g.fillStyle = '#ede9de'; g.fillRect(0, 0, W, H);
    const fold = g.createLinearGradient(W / 2 - 90, 0, W / 2 + 90, 0);
    fold.addColorStop(0, '#3b343000'); fold.addColorStop(.5, '#3b343022'); fold.addColorStop(1, '#3b343000');
    g.fillStyle = fold; g.fillRect(W / 2 - 90, 0, 180, H);
    const place = async (b, x, y, w, h, tilt) => {
      const im = await createImageBitmap(b), s = Math.min(w / im.width, h / im.height), iw = im.width * s, ih = im.height * s;
      g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(tilt);
      if (tilt) { g.shadowColor = '#3b343040'; g.shadowBlur = 16; g.shadowOffsetY = 4; g.drawImage(im, -iw / 2, -ih / 2, iw, ih); }
      else { g.globalCompositeOperation = 'darken'; g.drawImage(im, -iw / 2, -ih / 2, iw, ih); }
      g.restore();
    };
    await place(p.doodle, 110, 130, 780, 860, -.014);
    await place(p.plant, 1050, 80, 680, 1000, 0);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const down = (text, x, y, size, colour) => {
      g.font = `${size}px ${FONT}`; g.fillStyle = colour;
      for (let ch of text) { ch = { '「': '﹁', '」': '﹂' }[ch] || ch; const mark = '，。、：？'.includes(ch) && ch !== '：' && ch !== '？'; g.fillText(ch, x + (mark ? size * .55 : 0), y + (mark ? -size * .5 : 0)); y += size * 1.15; }
    };
    down(p.words[0], 1915, 110, 44, '#3b3430'); down(p.words[1], 1846, 104, 28, '#7b7067'); down(p.words[2], 1794, 104, 28, '#3b3430');
    g.font = `30px ${FONT}`; g.fillStyle = '#7b7067'; g.fillText(day(p.date) + '\u2002' + hour(p.date), 500, 1100);
    const r = plantNamed(p.kin);
    g.fillText(`${r[1]}  ${r[2]}`, 1410, 1125);
    return c;
  }
  async function download(p) {
    const file = await blob(await compose(p)), a = el('a');
    a.href = URL.createObjectURL(file); a.download = `${day(p.date)} ${p.words[0]}.jpg`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  }
  // ---- the whole diary as one file ------------------------------------------------
  const text = b => new Promise((yes, no) => { const r = new FileReader(); r.onload = () => yes(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });
  // Typed arrays would come back from JSON as plain objects, so they are written as plain lists.
  const plain = (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v;
  async function pack() {
    await load();
    const all = await Promise.all(pages.map(async p => ({ ...p, unsaved: undefined, doodle: await text(p.doodle), plant: await text(p.plant) })));
    return new Blob([JSON.stringify({ shanhushu: 1, pages: all }, plain)], { type: 'application/json' });
  }
  // Adds the pages of a backup to this diary. Pages already here are left as they are. Returns how many were new.
  async function unpack(file) {
    const data = JSON.parse(await file.text());
    const good = p => p && p.id != null && Number.isFinite(p.date) && Array.isArray(p.words) && p.words.length > 2 && p.words.every(w => typeof w === 'string') && Array.isArray(p.lines) && Array.isArray(p.size)
      && [p.doodle, p.plant].every(d => typeof d === 'string' && d.startsWith('data:image/jpeg;base64,'));
    if (data.shanhushu !== 1 || !Array.isArray(data.pages) || !data.pages.every(good)) throw new Error('not a diary');
    await load();
    const here = new Set(pages.map(p => p.id)), fresh = data.pages.filter(p => !here.has(p.id));
    for (const p of fresh) for (const side of ['doodle', 'plant']) p[side] = await (await fetch(p[side])).blob();
    const db = await opened;                     // all of them or none
    await new Promise((yes, no) => { const job = db.transaction('pages', 'readwrite'), s = job.objectStore('pages'); fresh.forEach(p => s.put(p)); job.oncomplete = yes; job.onerror = job.onabort = () => no(job.error); });
    await load();
    if (book.open) { pages.forEach(rename); if (!index.hidden) contents(true); }
    return fresh.length;
  }
  load();
  return window.diary = { keep, open, met, used, pack, unpack, compose, go, contents, get pages() { return pages; }, get turning() { return turning; } };
}
