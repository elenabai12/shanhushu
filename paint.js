// 珊瑚树: a small watercolour simulation.
// Wet texture: rgb = pigment floating in water (as optical density), a = water.
// Dry texture: rgb = pigment settled in the paper, a = how strongly clean water is lifting it.
{
// ---- things worth tuning by feel -------------------------------------------
const FEEL = {
  strength: 0.85,   // how much pigment a normal stroke carries
  pool: 0.016,      // pigment added per moment while you linger
  drying: 0.0016,   // evaporation per step
  rim: 6,           // how much faster edges dry, which drags pigment outward
  bleed: 0.04,      // wet colours mixing into each other
  push: 0.8,        // how hard a drop of water shoves damp paint outward (blooms)
  flow: 0.13,       // currents that carry wet colours into one another
  drift: 1,         // how far a stroke wanders between its two pigments (0 to 1)
  flick: 0.3,       // how fast a stroke must end to throw splatter (0 to 1)
  mute: 0.5,        // how far colours are softened toward grey (0 = pure pigment)
  weight: 0.68,     // how dark and heavy the paint is overall
  ghost: 0.17,      // how strongly the doodle shows through behind its plant
  grain: 0.55,      // paper texture showing through the paint
};
// Each paint is two pigments that never fully mix: name, one side, the other.
const PAINTS = [
  ['叶绿', '#8da63a', '#2b6a4e'], ['橄榄绿', '#b39a3c', '#4f6b3c'], ['赭黄', '#e6bd4a', '#bd6a35'],
  ['珊瑚红', '#ee8a3c', '#b92c42'], ['梅子紫', '#8a3048', '#2f3557'],
];
// radius in px, pigment, water, and how dry the brush is even when slow
const BRUSHES = [
  { name: '细笔', size: 2.5, strength: 1.15, water: .1, dry: .74, line: 2 },
  { name: '中笔', size: 15, strength: 1, water: 1, dry: 0, line: 6 },
  { name: '粗笔', size: 38, strength: .62, water: 1.15, dry: 0, line: 13 },
];
const STEPS_PER_SECOND = 120;

// ---- WebGL setup -----------------------------------------------------------
const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
if (!gl || !gl.getExtension('EXT_color_buffer_float')) {
  document.getElementById('sorry').hidden = false;
  throw new Error('WebGL2 float textures unavailable');
}

const HEAD = '#version 300 es\nprecision highp float;precision highp sampler2D;\n';
const FULL = HEAD + `void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;

const PAPER = HEAD + `
uniform float scale; out vec4 o;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
float psi(vec2 p){mat2 r=mat2(.8,.6,-.6,.8);return .6*n(r*p*.04+3.)+.5*n(r*r*r*p*.047+40.)+.4*n(r*r*p*.1+70.);}   // swirl map for the currents
void main(){
  vec2 p=gl_FragCoord.xy/scale;
  mat2 r=mat2(.8,.6,-.6,.8);
  float tooth=n(p*.62)*.45+n(r*p*.95+31.)*.35+n(r*r*p*.3+7.)*.2;
  float fibre=n(r*p*vec2(.05,.5)+90.);
  float soft=n(p*.045+12.)*.6+n(r*p*.11+50.)*.4;
  const float e=.5;
  vec2 cur=vec2(psi(p+vec2(0,e))-psi(p-vec2(0,e)),psi(p-vec2(e,0))-psi(p+vec2(e,0)))/(2.*e);
  o=vec4(clamp((tooth*.85+fibre*.15-.5)*1.7+.5,0.,1.),soft,clamp(cur*11.,-1.,1.));
}`;

const STAMP_V = HEAD + `
layout(location=0) in vec4 at;   // x, y, radius, dryness
layout(location=1) in vec4 load; // pigment rgb, water
uniform vec2 size; out vec2 uv; flat out float dry; flat out vec4 l;
void main(){
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  uv=q*1.3; dry=at.w; l=load;
  gl_Position=vec4((at.xy+uv*at.z)/size*2.-1.,0,1);
}`;
const STAMP_F = HEAD + `
in vec2 uv; flat in float dry; flat in vec4 l;
uniform sampler2D paper; uniform bool lift; out vec4 o;
void main(){
  vec4 h=texelFetch(paper,ivec2(gl_FragCoord.xy),0);
  float d=length(uv)+(h.g-.5)*.5+(h.r-.5)*.12;
  float m=smoothstep(1.,.8,d);
  float t=mix(-.3,.66,dry);
  m*=smoothstep(t-.12,t+.12,h.r);
  o=lift?vec4(0,0,0,m*l.a):l*m;
}`;

const STEP = HEAD + `
uniform sampler2D wet,dryT,paper; uniform float drying,rim,bleed,push,flow;
layout(location=0) out vec4 oWet; layout(location=1) out vec4 oDry;
const ivec2 N[4]=ivec2[4](ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1));
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), top=textureSize(wet,0)-1;
  vec4 a=texelFetch(wet,p,0), d=texelFetch(dryT,p,0);
  vec4 h=texelFetch(paper,p,0);
  a.a=min(a.a,1.);
  vec3 P=a.rgb; float w=a.a, edge=0., L=d.a;
  for(int i=0;i<4;i++){
    ivec2 q=p+N[i];
    if(any(lessThan(q,ivec2(0)))||any(greaterThan(q,top))) continue;
    vec4 b=texelFetch(wet,q,0); b.a=min(b.a,1.);
    vec4 hq=texelFetch(paper,q,0); float lq=texelFetch(dryT,q,0).a;
    float both=step(.02,min(a.a,b.a));
    // very wet paint creeps into dry paper, along its low spots
    float creep=smoothstep(.6,1.,max(a.a,b.a))*smoothstep(.62,.38,(h.g+hq.g)*.32+(h.r+hq.r)*.18)*.3;
    float f=.2*(a.a-b.a)*max(both,creep);
    w-=f;
    // clean water spreads as a front, faster through soft paper, and carries paint ahead of it
    float soft=mix(.15,1.,smoothstep(.32,.62,(h.g+hq.g)*.32+(h.r+hq.r)*.18));
    float g=(d.a-lq)*both*soft;
    L-=.2*g*min(1.,(d.a+lq)*.5);
    float c=clamp(f/max(f>0.?a.a:b.a,1e-4)+push*g
      +flow*dot(h.ba+hq.ba,vec2(N[i]))*.5*min(a.a,b.a)*both/(1.+4.*(d.a+lq)),-.2,.2);
    P-=c>0.?a.rgb*c:b.rgb*c;
    P-=bleed*(a.rgb-b.rgb)*both;
    edge+=1.-step(.02,texelFetch(wet,clamp(p+N[i]*3,ivec2(0),top),0).a);
  }
  w=max(0.,w-drying*(1.+rim*edge*.25));
  P=max(P,0.);
  vec3 up=d.rgb*min(.02,d.a*.014);
  vec3 down=w<.006?P:P*(.002+.12*(1.-smoothstep(0.,.14,w)));
  oWet=vec4(P-down+up,w);
  oDry=vec4(d.rgb+down-up,L<.004?0.:min(L,2.5)*.988);
}`;

const INK = `
vec3 ink(vec3 k,vec2 h,float grain){
  k=mix(k,vec3(dot(k,vec3(.3,.42,.28))),${FEEL.mute.toFixed(3)})*${FEEL.weight.toFixed(3)};
  k*=max(0.,1.+grain*(.5-h.r)*1.6+(h.g-.5)*.35);
  float m=max(k.r,max(k.g,k.b));
  return k*(m>1e-4?1.7*(1.-exp(-m/1.7))/m:1.);
}`;
const SHOW = HEAD + INK + `
uniform sampler2D wet,dryT,paper; uniform vec2 view; uniform float ratio,grain,turned,ghost,time,unit,rain,snow; uniform vec3 air; out vec4 o;
void main(){
  vec2 s=vec2(textureSize(wet,0));
  vec2 uv=vec2(gl_FragCoord.x,view.y-gl_FragCoord.y)*ratio/s, e=1./s;
  vec4 a=texture(wet,uv); vec3 k=a.rgb+texture(dryT,uv).rgb;
  if(turned>0.){                                // seen through the page: soft and faint
    vec3 b=vec3(0);
    for(int i=0;i<12;i++){float t=float(i)*2.4; vec2 d=vec2(cos(t),sin(t))*sqrt(float(i)+.5)*1.9*e; b+=texture(wet,uv+d).rgb+texture(dryT,uv+d).rgb;}
    k=mix(k,b/12.*ghost,turned); a*=1.-turned;
  }
  vec2 h=texture(paper,uv).rg;
  float slope=h.r-texture(paper,uv-e*1.2).r;
  k*=1.+.18*smoothstep(0.,.5,a.a);            // wet colour is richer, and dries paler
  k=ink(k,h,grain);
  vec3 c=vec3(.929,.914,.871)*(1.+slope*.045+(h.g-.5)*.018);
  c*=exp(-k);
  c*=1.-.045*smoothstep(0.,.5,a.a);           // wet paper is a touch darker
  c+=.22*smoothstep(.3,1.,a.a)*smoothstep(.12,.4,slope); // and catches a little light
  // the season in the paper and in the air
  c*=mix(vec3(1),vec3(1.,.976,.925),air.x)*mix(vec3(1),vec3(.937,.962,1.),air.y)*mix(vec3(1),vec3(.982,1.002,.966),air.z);
  if(air.y+air.z>.01){
    vec2 q=uv*s/unit;
    for(int i=0;i<3;i++){
      float z=float(i), size=58.+z*34.;
      vec2 w=q+vec2(sin(time*(.35+z*.1)+q.y*.01+z)*16.,air.y>air.z?-time*(20.+z*13.):time*(9.+z*4.));
      vec2 id=floor(w/size), r=fract(sin(vec2(dot(id,vec2(127.1,311.7)),dot(id,vec2(269.5,183.3)))+z*7.)*43758.5);
      float d=length(w-(id+.2+.6*r)*size), big=(air.y>air.z?1.3:.8)+r.x*(1.1+z*.5);
      float dot_=smoothstep(big+.9,big-.6,d);
      c=mix(c,vec3(.99),dot_*air.y*.95*step(r.y,snow));                         // snow
      c*=mix(vec3(1),vec3(.86,.83,.45),dot_*air.z*.6*step(.45,r.y));   // pollen
    }
  }
  if(rain>.01){                                 // a passing shower: drops land and bloom, a few fall past
    vec2 q=uv*s/unit; c*=mix(vec3(1),vec3(.968,.981,.994),rain);
    for(int i=0;i<3;i++){
      float z=float(i), size=150.+z*76.; vec2 id=floor(q/size);
      float own=fract(sin(dot(id,vec2(41.3,289.1))+z*17.)*9871.3), life=time*.33+own*9., f=fract(life);
      vec3 r=fract(sin(vec3(1.,2.3,3.7)*(dot(id,vec2(127.1,311.7))+floor(life)*7.7+z*31.))*4375.85);
      float d=length(q-(id+.25+.5*r.xy)*size)+(h.g-.5)*9., big=(7.+22.*r.z)*sqrt(min(1.,f*2.2)+.05), on=step(r.z*r.x,.34)*rain*(1.-f)*smoothstep(0.,.04,f);
      c*=mix(vec3(1),vec3(.8,.885,.95),on*(.34*smoothstep(big,big*.3,d)+.5*smoothstep(big,big-2.5,d)*smoothstep(big-7.,big-1.,d)));
    }
    vec2 w=vec2(q.x+q.y*.1,q.y-time*820.)/vec2(64.,300.), id=floor(w), r=fract(sin(vec2(dot(id,vec2(127.1,311.7)),dot(id,vec2(269.5,183.3))))*43758.5);
    vec2 l=(fract(w)-vec2(.1+.8*r.x,.3+.4*r.y))*vec2(64.,300.);
    c*=1.-.11*rain*step(r.y,.45)*smoothstep(1.1,.3,abs(l.x))*smoothstep(26.,4.,abs(l.y));
  }
  o=vec4(c,1);
}`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i).name;
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}
const paperP = program(FULL, PAPER), stampP = program(STAMP_V, STAMP_F),
      stepP = program(FULL, STEP), showP = program(FULL, SHOW), partP = program(HEAD + PART_V, HEAD + INK + PART_F);

const plainVAO = gl.createVertexArray(), stampVAO = gl.createVertexArray(), stampBuf = gl.createBuffer();
gl.bindVertexArray(stampVAO);
gl.bindBuffer(gl.ARRAY_BUFFER, stampBuf);
for (const i of [0, 1]) {
  gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
  gl.vertexAttribDivisor(i, 1);
}

const partVAO = gl.createVertexArray(), partBuf = gl.createBuffer();
gl.bindVertexArray(partVAO);
gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
for (const i of [0, 1, 2, 3, 4, 5]) {
  gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 96, i * 16);
}

function texture(w, h) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t;
}
function target(...tex) {
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  return f;
}
function sheet(w, h) {
  const wet = texture(w, h), dry = texture(w, h);
  return { wet, dry, both: target(wet, dry), wetOnly: target(wet), dryOnly: target(dry) };
}
function discard(s) {
  gl.deleteTexture(s.wet); gl.deleteTexture(s.dry);
  for (const f of [s.both, s.wetOnly, s.dryOnly]) gl.deleteFramebuffer(f);
}
function bind(prog, textures) {
  gl.useProgram(prog.p);
  Object.entries(textures).forEach(([name, t], i) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(prog.u[name], i);
  });
}

// ---- the sheet of paper ----------------------------------------------------
function blank(w, h) {
  const t = texture(w, h), f = target(t);
  gl.viewport(0, 0, w, h); gl.useProgram(paperP.p); gl.uniform1f(paperP.u.scale, scale);
  gl.bindVertexArray(plainVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.deleteFramebuffer(f);
  return t;
}
let scale = 0, W = 0, H = 0, now, next, paper;
function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  if (!scale) scale = Math.min(dpr, 1.5);
  // The sheet only ever grows, so shrinking the window never crops a painting.
  const w = Math.max(W, Math.ceil(innerWidth * scale)), h = Math.max(H, Math.ceil(innerHeight * scale));
  if (w !== W || h !== H) {
    const old = now, a = sheet(w, h), b = sheet(w, h);
    if (old) {
      for (const k of ['wetOnly', 'dryOnly']) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old[k]);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, a[k]);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      discard(old); discard(next); gl.deleteTexture(paper);
    }
    now = a; next = b; W = w; H = h;
    paper = blank(W, H);
  }
  show();   // resizing blanks the canvas, so redraw in the same moment
  wake();
}

// ---- brush -----------------------------------------------------------------
const density = hex => [1, 3, 5].map(i => {
  const v = parseInt(hex.slice(i, i + 2), 16) / 255;
  return -Math.log(Math.min(.98, v / .93));
});
const pigments = PAINTS.map(p => [density(p[1]), density(p[2])]);
const CLEAN = [[0, 0, 0], [0, 0, 0]];
const blend = ([a, b], t) => a.map((v, i) => v + (b[i] - v) * t);
const garden = makePlanter(density, blend, () => matchMedia('(prefers-reduced-motion: reduce)').matches);
// The brush drifts between its two pigments as it travels.
function tone(s) {
  const d = s.trail / (brush.size * 2 + 14) + s.phase;
  const t = .5 + .5 * Math.sin(d) * .75 + .5 * Math.sin(d * 2.3 + s.phase) * .4;
  return blend(s.pair, .5 + (Math.min(1, Math.max(0, t)) - .5) * FEEL.drift);
}
let brush = BRUSHES[1];
let paint = 3;                       // index into PAINTS, or -1 for clean water
let stroke = null, queue = [];
let spoken = false;                  // whether the plant has said its two lines yet
let log = [];                        // every stroke in order, water too, so the book can paint it again
let named = null;                    // what the plant on this paper is called, and which real plant it is
let sheetOf = null;                  // this paper's page in the book: its id, and when its first line was drawn
let view = 'doodle', turned = 0;     // which side of the page is up, and how far it has turned

function stamp(k, x, y, r, dry, amount, water) {
  queue.push(x * scale, y * scale, r * scale, dry, k[0] * amount, k[1] * amount, k[2] * amount, water);
}
function radius(s) {
  const press = s.pen ? .45 + s.pressure * 1.1 : 1;
  return brush.size * press * (1.12 - .55 * s.speed) * (paint < 0 ? 1.35 : 1);
}
function moveTo(s, x, y, time) {
  const dt = Math.max(1, time - s.time), dist = Math.hypot(x - s.rawX, y - s.rawY);
  s.speed += (Math.min(1, dist / dt / 2.6) - s.speed) * Math.min(1, dt / 70);
  if (dist > .5) s.heading = Math.atan2(y - s.rawY, x - s.rawX);
  s.rawX = x; s.rawY = y; s.time = time;
  const tx = s.x + (x - s.x) * .6, ty = s.y + (y - s.y) * .6;   // a soft, slightly lazy hand
  const dx = tx - s.x, dy = ty - s.y, len = Math.hypot(dx, dy);
  if (dist > .8) { s.still = 0; s.pooled = false; }
  let at = s.left;
  while (at <= len) {
    const r = radius(s), gap = Math.max(.6, r * .17), t = len ? at / len : 0;
    const dry = paint < 0 ? 0 : Math.max(brush.dry, s.speed * 1.15 - .12);
    s.trail += gap;
    stamp(tone(s), s.x + dx * t, s.y + dy * t, r, dry, FEEL.strength * brush.strength * s.load * .1 * (1 - .35 * s.speed), .16 * brush.water * (1 - .7 * dry));
    at += gap;
    // now and then a drop of one pure pigment falls into the wet stroke and spreads
    if (paint >= 0 && !brush.dry && dry < .3 && (s.charge -= gap) < 0) {
      s.charge = r * (.5 + Math.random());
      const a = Math.random() * 6.28, off = r * .6 * Math.random(), k = s.pair[Math.random() < .5 ? 0 : 1];
      for (let j = 0; j < 4; j++) stamp(k, s.x + dx * t + Math.cos(a) * off, s.y + dy * t + Math.sin(a) * off,
        r * (.22 + Math.random() * .2), 0, FEEL.strength * FEEL.drift * .16, .1);
    }
  }
  s.left = at - len; s.x = tx; s.y = ty;
  garden.follow(s, radius(s), tone(s));
}
canvas.addEventListener('pointerdown', e => {
  if (stroke || e.button || view !== 'doodle') return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  stroke = { id: e.pointerId, pen: e.pointerType === 'pen', pressure: e.pressure || .5, x: e.clientX, y: e.clientY,
    rawX: e.clientX, rawY: e.clientY, time: e.timeStamp, speed: .15, left: 0, still: 0, load: .85 + Math.random() * .3,
    heading: 0, pair: paint < 0 ? CLEAN : pigments[paint], phase: Math.random() * 6.28, trail: 0, charge: 0 };
  for (let i = 0; i < 5; i++) stamp(tone(stroke), stroke.x, stroke.y, radius(stroke) * .85, brush.dry, FEEL.strength * brush.strength * .09, .16 * brush.water);
  document.body.classList.add('painting');
  wake();
});
canvas.addEventListener('pointermove', e => {
  if (!stroke || e.pointerId !== stroke.id) return;
  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const c of events.length ? events : [e]) {
    stroke.pressure = c.pressure || .5;
    moveTo(stroke, c.clientX, c.clientY, c.timeStamp);
  }
  wake();
});
// A quick flick at the end throws a few drops ahead of the brush.
function splatter(s) {
  const force = (s.speed - FEEL.flick) / (1 - FEEL.flick), big = Math.sqrt(brush.size / 15);
  const drops = 4 + Math.round(force * 6 + Math.random() * 3);
  for (let i = 0; i < drops; i++) {
    const far = (18 + Math.random() ** 1.5 * (60 + 130 * force)) * big;
    const a = s.heading + (Math.random() + Math.random() - 1) * .55;
    const r = (1.5 + Math.random() ** 2 * 5.5) * big;
    const k = blend(s.pair, Math.random());
    for (let j = 0; j < 5; j++) stamp(k, s.rawX + Math.cos(a) * far, s.rawY + Math.sin(a) * far, r, 0, FEEL.strength * .17, .16);
  }
}
function lift(e) {
  if (!stroke || e.pointerId !== stroke.id) return;
  if (e.type === 'pointerup' && stroke.speed > FEEL.flick && e.timeStamp - stroke.time < 90) { splatter(stroke); wake(); }
  if (paint >= 0 && !sheetOf) sheetOf = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), date: Date.now() };
  if (paint >= 0) { garden.finish(stroke, radius(stroke), tone(stroke), paint); document.body.classList.add('marked'); }
  log.push({ paint, brush: BRUSHES.indexOf(brush), path: stroke.path || [{ x: stroke.x, y: stroke.y, r: radius(stroke), k: tone(stroke), v: 0 }], pools: stroke.pools || [] });
  stroke = null;
  document.body.classList.remove('painting');
}
canvas.addEventListener('pointerdown', e => { if (view === 'plant' && turned === 1) garden.tap(e.clientX, e.clientY); });   // 含羞草 and a few others answer a tap
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(t, lift);

function linger(s, dt) {
  s.still += dt;
  if (s.still < .12) return;
  if (s.still > .7 && !s.pooled && paint >= 0) { s.pooled = true; garden.linger(s, tone(s)); }
  s.speed *= .9;
  const grow = 1 + Math.min(.7, (s.still - .12) * .3);
  s.trail += dt * brush.size;
  stamp(tone(s), s.x, s.y, radius(s) * grow, 0, FEEL.pool * brush.strength * dt * 60 / (1 + s.still * .5), .05);
}

// ---- each frame ------------------------------------------------------------
function flush() {
  if (!queue.length) return;
  gl.viewport(0, 0, W, H);
  bind(stampP, { paper });
  gl.uniform2f(stampP.u.size, W, H);
  gl.bindVertexArray(stampVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, stampBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(queue), gl.STREAM_DRAW);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  const count = queue.length / 8;
  gl.uniform1i(stampP.u.lift, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, now.wetOnly);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  if (paint < 0) {
    gl.uniform1i(stampP.u.lift, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, now.dryOnly);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
  gl.disable(gl.BLEND);
  queue = [];
}
function step() {
  gl.viewport(0, 0, W, H);
  bind(stepP, { wet: now.wet, dryT: now.dry, paper });
  for (const k of ['drying', 'rim', 'bleed', 'push', 'flow']) gl.uniform1f(stepP.u[k], FEEL[k]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, next.both);
  gl.bindVertexArray(plainVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
  [now, next] = [next, now];
}
// Draws the page. With a scene, draws a page of the book instead, in the canvas's lower left corner.
function show(scene) {
  const g = scene ? scene.garden : garden, d = scene ? scene.d : canvas.width / innerWidth, t = scene ? scene.vis : turned;
  const w = scene ? Math.round(scene.w * d) : canvas.width, h = scene ? Math.round(scene.h * d) : canvas.height;
  const weather = air(g, t), sky = g.sky;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  bind(showP, { wet: now.wet, dryT: now.dry, paper });
  gl.uniform2f(showP.u.view, w, h);
  gl.uniform1f(showP.u.ratio, scale / d);
  gl.uniform1f(showP.u.grain, FEEL.grain);
  const gone = Math.min(1, Math.max(0, (g.time - GROW.trace) / 4));   // the trace fades as its lines leave
  gl.uniform1f(showP.u.ghost, scene ? 0 : FEEL.ghost * (1 - .72 * gone));
  gl.uniform1f(showP.u.unit, scale);
  gl.uniform1f(showP.u.time, g.time);
  gl.uniform3fv(showP.u.air, weather); gl.uniform1f(showP.u.rain, sky.rain * t); gl.uniform1f(showP.u.snow, sky.snow);
  gl.uniform1f(showP.u.turned, scene ? 1 : t * t * (3 - 2 * t));
  gl.bindVertexArray(plainVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
  showGarden(g, t, w, h, d, weather, scene ? scene.from : [0, 0, 1], sky);
}
// How much autumn, winter and spring there is right now. Summer is none of them.
function air(g, t) {
  const y = g.year, ramp = (a, b) => { const v = Math.min(1, Math.max(0, (y - a) / (b - a))); return v * v * (3 - 2 * v); };
  return [ramp(.12, .28) * (1 - ramp(.46, .56)), ramp(.48, .58) * (1 - ramp(.7, .77)), ramp(.72, .8) * (1 - ramp(.9, 1))].map(v => v * t);
}
let sent = null, sentLength = 0;
function showGarden(g, vis, w, h, d, weather, from, sky) {
  const parts = g.parts, u = partP.u;
  if (!parts.length || !vis) return;
  bind(partP, { paper });
  gl.uniform2f(u.win, w / d, h / d);
  gl.uniform2f(u.view, w, h);
  gl.uniform1f(u.ratio, scale / d);
  gl.uniform1f(u.grain, FEEL.grain);
  gl.uniform1f(u.time, g.time);
  gl.uniform1f(u.ripen, GROW.ripen);
  gl.uniform1f(u.vis, vis);
  gl.uniform1f(u.span, g.span);
  gl.uniform1f(u.wind, GROW.wind);
  gl.uniform2f(u.foot, g.foot.x, g.foot.y);
  gl.uniform1f(u.year, g.year);
  gl.uniform3fv(u.air, weather);
  gl.uniform3fv(u.from, from);
  gl.uniform4fv(u['lost[0]'], sky.lost); gl.uniform4fv(u.fold, sky.fold); gl.uniform2fv(u.gale, sky.wind); gl.uniform2fv(u.shut, sky.shut);
  for (const k of ['rain', 'dance', 'airy', 'order', 'early', 'red']) gl.uniform1f(u[k], sky[k]);
  gl.bindVertexArray(partVAO);
  if (sent !== parts || sentLength !== parts.length) {
    gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(parts), gl.DYNAMIC_DRAW);
    sent = parts; sentLength = parts.length;
  }
  gl.enable(gl.BLEND);
  // first lift a little of the paint underneath, then glaze the new growth over it
  for (const lifting of [1, 0]) {
    gl.uniform1i(u.lifting, lifting);
    if (lifting) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.drawArrays(gl.TRIANGLES, 0, parts.length / 24);
  }
  gl.disable(gl.BLEND);
}
let running = false, last = 0, owed = 0, wetSteps = 0;
function wake() {
  wetSteps = STEPS_PER_SECOND * 10;   // long enough for everything to dry, then rest
  if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
}
// Press the finished plant into the book: one picture of the doodle, one of the plant in summer.
// Growing the same paper again replaces its page instead of adding another.
const guest = makePlanter(density, blend, () => matchMedia('(prefers-reduced-motion: reduce)').matches);
let scene = null, playing = 0;

// Paints a page's doodle again on its own sheet, stroke by stroke, with the same wet paint.
// Pace comes from how fast the hand really moved, hurried along if it would take longer than REPLAY seconds.
const REPLAY = 5;                    // the longest a doodle takes to repaint
const GROWING = 1.9;                 // how much faster plants grow in the book than on the page
function repaint(page, c) {
  const [w, h] = page.size, all = page.lines, GAP = 220, REST = 450;
  let own = { W: Math.ceil(w * scale), H: Math.ceil(h * scale), queue: [], paint: 0, brush: BRUSHES[1] };
  own.now = sheet(own.W, own.H); own.next = sheet(own.W, own.H); own.paper = blank(own.W, own.H);
  // borrow the painting tools for a moment, then hand them back exactly as they were
  const use = act => {
    const mine = { W, H, now, next, paper, queue, paint, brush };
    ({ W, H, now, next, paper, queue, paint, brush } = own);
    act();
    own = { W, H, now, next, paper, queue, paint, brush };
    ({ W, H, now, next, paper, queue, paint, brush } = mine);
  };
  const brushOf = s => {                         // older pages didn't note the brush, but its width gives it away
    if (s.brush >= 0) return BRUSHES[s.brush];
    const r = s.path.map(q => q.r).sort((a, b) => a - b)[s.path.length >> 1];
    return BRUSHES[r < 5 ? 0 : r < 21 ? 1 : 2];
  };
  const took = (a, b) => Math.min(400, Math.hypot(b.x - a.x, b.y - a.y) / (2.6 * Math.max(.03, b.v)));
  let total = 0;
  for (const s of all) { total += GAP + REST * s.pools.length; for (let i = 1; i < s.path.length; i++) total += took(s.path[i - 1], s.path[i]); }
  const rate = Math.max(1, total / REPLAY / 1000);
  let spent = 0;
  let si = 0, pi = 0, wait = 0, owed = 0, charge = 0, dryFor = 0;
  const wetness = (q, dry) => [FEEL.strength * brush.strength * .1 * (1 - .35 * q.v), .16 * brush.water * (1 - .7 * dry)];
  const dryness = q => paint < 0 ? 0 : Math.max(brush.dry, q.v * 1.15 - .12);
  function touch(s) {
    paint = s.paint; brush = brushOf(s); charge = 0;
    const q = s.path[0];
    for (let i = 0; i < 5; i++) stamp(q.k, q.x, q.y, q.r * .85, brush.dry, FEEL.strength * brush.strength * .09, .16 * brush.water);
  }
  function drag(s, a, b) {
    const len = Math.hypot(b.x - a.x, b.y - a.y), gap = Math.max(.6, b.r * .17), n = Math.max(1, Math.round(len / gap)), dry = dryness(b), [amount, water] = wetness(b, dry);
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      stamp(blend([a.k, b.k], t), x, y, a.r + (b.r - a.r) * t, dry, amount * len / n / gap, water * len / n / gap);
      if (paint >= 0 && !brush.dry && dry < .3 && (charge -= len / n) < 0) {
        charge = b.r * (.5 + Math.random());
        const o = Math.random() * 6.28, off = b.r * .6 * Math.random(), k = pigments[paint][Math.random() < .5 ? 0 : 1];
        for (let j = 0; j < 4; j++) stamp(k, x + Math.cos(o) * off, y + Math.sin(o) * off, b.r * (.22 + Math.random() * .2), 0, FEEL.strength * FEEL.drift * .16, .1);
      }
    }
  }
  function advance(ms) {
    while (si < all.length) {
      if (wait > 0) { const t = Math.min(wait, ms); wait -= t; ms -= t; if (wait > 0) return; }
      const s = all[si], p = s.path;
      if (!pi) { touch(s); pi = 1; continue; }
      for (const q of s.pools) if (q.at === pi) { for (let i = 0; i < 12; i++) stamp(q.k, q.x, q.y, p[Math.min(pi, p.length - 1)].r * 1.2, 0, FEEL.pool * brush.strength * 1.6, .05); wait += REST; }
      if (pi < p.length) { drag(s, p[pi - 1], p[pi]); wait += took(p[pi - 1], p[pi]); pi++; continue; }
      const z = p[p.length - 1], y = p[Math.max(0, p.length - 3)];
      if (paint >= 0 && z.v > FEEL.flick && p.length > 3) splatter({ speed: z.v, heading: Math.atan2(z.y - y.y, z.x - y.x), pair: pigments[paint], rawX: z.x, rawY: z.y });
      flush(); si++; pi = 0; wait = GAP;
    }
  }
  return {
    get lifting() { return spent > total * .7 || si >= all.length; },   // the first lines lift while the last are still being painted
    get done() { return dryFor > 9; },
    tick(dt) {
      use(() => {
        if (si < all.length) { advance(dt * 1000 * rate); spent += dt * 1000 * rate; } else dryFor += dt;
        flush();
        owed += dt * STEPS_PER_SECOND;
        while (owed >= 1) { step(); owed--; }
        const d = Math.min(canvas.width / w, canvas.height / h, canvas.width / innerWidth), vw = Math.round(w * d), vh = Math.round(h * d);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, vw, vh);
        bind(showP, { wet: now.wet, dryT: now.dry, paper });
        gl.uniform2f(showP.u.view, vw, vh); gl.uniform1f(showP.u.ratio, scale / d); gl.uniform1f(showP.u.grain, FEEL.grain);
        gl.uniform1f(showP.u.turned, 0); gl.uniform3f(showP.u.air, 0, 0, 0); gl.uniform1f(showP.u.rain, 0); gl.uniform1f(showP.u.unit, scale);
        gl.bindVertexArray(plainVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(canvas, 0, canvas.height - vh, vw, vh, 0, 0, c.width, c.height);
      });
    },
    end() { discard(own.now); discard(own.next); gl.deleteTexture(own.paper); },
  };
}
const theatre = {                    // where the book's plants come alive
  // Sets a page on the stage: bare paper, waiting to begin, or already in early summer.
  set(page, w, h, area, grown) {
    theatre.drop(); guest.load(page.lines); guest.grow(area); guest.be(page.kin); if (grown) guest.skip();
    scene = { garden: guest, w, h, d: 1, vis: 1, fade: 0, rise: false, grown, waiting: !grown, from: [0, 0, 1] };
  },
  tap(x, y) { if (scene && scene.grown) guest.tap(x, y); },
  draw(c) {
    const d = scene.d = Math.min(canvas.width / innerWidth, canvas.width / scene.w, canvas.height / scene.h);
    const w = Math.round(scene.w * d), h = Math.round(scene.h * d);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    show(scene);
    c.getContext('2d').drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
  },
  run(c) {
    const me = ++playing; let then = performance.now();
    const beat = t => {
      if (me !== playing) return;
      const dt = Math.min(.05, Math.max(0, (t - then) / 1000)); then = t;
      if (scene.fade > 0) {                      // the old plant leaves and a clean sheet comes in
        guest.tick(dt); scene.fade -= dt; scene.vis = Math.max(0, scene.fade / .6); scene.sheet.style.opacity = 1 - scene.vis;
        if (scene.fade <= 0) { guest.replay(); scene.vis = 1; }
      } else {
        const r = scene.again;
        if (r) { r.tick(dt); if (r.lifting) scene.waiting = false; if (r.done) theatre.drop(true); }
        if (!scene.waiting) guest.tick(dt * (scene.grown ? 1 : GROWING));
        if (scene.rise) { scene.vis = Math.min(1, scene.vis + dt / .6); scene.rise = scene.vis < 1; }
        if (!scene.grown && guest.time > guest.span - 1) { scene.grown = true; scene.told(); }
      }
      theatre.draw(c);
      if (guest.alive()) requestAnimationFrame(beat);
    };
    requestAnimationFrame(beat);
  },
  facts(page) { const g = makePlanter(density, blend, () => true); g.load(page.lines); g.grow(); return g.data; },
  stop(leave) { playing++; theatre.drop(false, leave); },
  drop(softly, leave) {              // puts the repainted sheet away and shows the kept picture (or leaves it, if the page is turning)
    if (!scene || !scene.again) return;
    const c = scene.sheet; scene.again.end(); scene.again = null;
    if (leave) return;
    if (softly) c.animate([{ opacity: 1 }, { opacity: 0 }], 1200).finished.then(() => c.remove(), () => {}); else c.remove();
  },
  get busy() { return !!scene && !scene.grown; },
  // Paints the doodle on c, lifts its lines from where it lies, grows the plant, then calls told. fade: a plant is standing there now.
  play(from, page, c, told, fade) {
    theatre.drop();
    Object.assign(scene, { from, fade: fade ? .6 : 0, sheet: c, again: repaint(page, c), told, grown: false, waiting: true, rise: false });
  },
  finish() {                         // skip to the end: the whole doodle, the grown plant, the words
    if (!theatre.busy) return;
    theatre.drop(true); guest.skip();
    Object.assign(scene, { fade: 0, vis: 0, rise: true, grown: true, waiting: false });
    scene.told();
  },
};
const book = makeBook(theatre);
function picture(x, y, w, h) {
  const d = canvas.width / innerWidth, c = document.createElement('canvas'), s = Math.min(1, 1300 / (Math.max(w, h) * d));
  c.width = Math.round(w * d * s); c.height = Math.round(h * d * s);
  c.getContext('2d').drawImage(canvas, x * d, y * d, w * d, h * d, 0, 0, c.width, c.height);
  return c;
}
function press() {
  const was = turned, b = garden.box, pad = 34 + Math.max(b.w, b.h) * .05;
  const w = Math.min(innerWidth, Math.max(b.w, b.h * .62) + pad * 2), h = Math.min(innerHeight, Math.max(b.h, b.w * .8) + pad * 2);
  const inside = (v, size, all) => Math.max(0, Math.min(all - size, v));
  turned = 0; show();
  const doodle = picture(0, 0, innerWidth, innerHeight);
  let plant;
  turned = 1; garden.summer(() => { show(); plant = picture(inside(b.x + b.w / 2 - w / 2, w, innerWidth), inside(b.y + b.h / 2 - h / 2, h, innerHeight), w, h); });
  turned = was; show();
  book.keep({ ...sheetOf, words: named.words, kin: named.plant[1], real: true, lines: log.map(s => ({ ...s, path: s.path.map(({ x, y, r, k, v }) => ({ x, y, r, k, v })) })), size: [innerWidth, innerHeight] }, doodle, plant);
}
addEventListener('bookclosed', () => wake());
function frame(t) {
  if (document.body.classList.contains('reading')) { running = false; return; }   // rest while the book is open
  const dt = Math.min(.05, Math.max(0, (t - last) / 1000)); last = t;
  if (stroke) { linger(stroke, dt); wake(); }
  flush();
  const to = view === 'plant' ? 1 : 0;
  if (turned !== to) turned = to ? Math.min(1, turned + dt / 1.8) : Math.max(0, turned - dt / .9);
  if (to && turned > .45) garden.tick(dt);
  if (to) { const y = garden.year, now = y < .14 ? '夏' : y < .5 ? '秋' : y < .74 ? '冬' : '春'; if (document.body.dataset.season !== now) document.body.dataset.season = now; }
  if (to && !spoken && garden.time > garden.span - 1) { spoken = true; document.body.classList.add('spoken'); press(); }
  owed += dt * STEPS_PER_SECOND;
  while (owed >= 1) { if (wetSteps > 0) { step(); wetSteps--; } owed--; }
  show();
  if (wetSteps > 0 || turned !== to || (to && garden.alive())) requestAnimationFrame(frame); else running = false;
}

// ---- controls --------------------------------------------------------------
const [brushBox, paintBox] = document.querySelectorAll('nav div');
function button(box, label, html, act) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.name = label.split('，')[0]; b.setAttribute('aria-label', label); b.innerHTML = html;
  b.addEventListener('click', act); box.append(b);
  return b;
}
const sizes = BRUSHES.map((b, i) => button(brushBox, b.name,
  `<svg width="34" height="28" viewBox="0 0 34 28" aria-hidden="true"><path d="M8 17c5-9 8 4 18-6" stroke-width="${b.line}"/></svg>`, () => size(i)));
function size(i) {
  flush();
  brush = BRUSHES[i];
  sizes.forEach((b, j) => b.setAttribute('aria-pressed', j === i));
}
size(1);
const choices = PAINTS.map(([name, c, d], i) => button(paintBox, name, `<i style="--c:${c};--d:${d};--r:${[-14, 9, -5, 16, -10][i]}deg"></i>`, () => choose(i)));
choices.push(button(paintBox, '清水，把颜色晕开', '<i style="--r:0deg"></i>', () => choose(-1)));
choices[5].id = 'water';
function choose(i) {
  flush();
  paint = i;
  choices.forEach((b, j) => b.setAttribute('aria-pressed', j === (i < 0 ? 5 : i)));
}
choose(paint);

// Asks once more before the painting goes.
let sure = 0;
const fresh = button(paintBox, '换一张新纸', '新纸', () => {
  if (sure) {
    calm(); garden.clear(); sheetOf = null; log = []; look('doodle'); turned = 0; document.body.classList.remove('marked');
    for (const s of [now, next]) { gl.bindFramebuffer(gl.FRAMEBUFFER, s.both); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    wake();
  } else {
    fresh.textContent = '确定'; fresh.setAttribute('aria-label', '再点一次，换新纸');
    sure = setTimeout(calm, 3000);
  }
});
fresh.id = 'paper'; delete fresh.dataset.name;     // its name is already written on it
function calm() { clearTimeout(sure); sure = 0; fresh.textContent = '新纸'; fresh.setAttribute('aria-label', '换一张新纸'); }

// Turn the page over: the doodle stays as it is, and its plant is drawn on the other side.
const turn = document.getElementById('turn'), word = document.getElementById('word');
function look(at) {
  view = at; document.body.dataset.view = at;
  turn.setAttribute('aria-label', at === 'plant' ? '回到涂鸦' : '看它长成什么');
  turn.title = at === 'plant' ? '回到涂鸦' : '看它长成什么';
}
turn.addEventListener('click', () => {
  if (stroke || garden.empty) return;
  calm();
  if (view === 'doodle' && garden.stale) {
    turned = 0; garden.grow();
    spoken = false; document.body.classList.remove('spoken');
    named = speak(garden.data, book.met(sheetOf && sheetOf.id), book.used(sheetOf && sheetOf.id));
    garden.be(named.plant[1]);
    nameIt(word.children[0], named.words[0], named.plant);
    word.children[1].textContent = named.words[1]; word.children[2].textContent = named.words[2]; word.children[3].textContent = named.plant[1];
  }
  look(view === 'doodle' ? 'plant' : 'doodle');
  wake();
});
look('doodle');

addEventListener('resize', resize);
resize();
}
