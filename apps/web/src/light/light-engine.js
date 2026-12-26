/*!
 * Becker Bright — light engine
 * Animated light rays + lens flare that interact with the DOM. No dependencies.
 *
 * DOM API (space-separated tokens in data-light):
 *   data-light="opaque"        blocks rays completely (soft penumbra that widens with distance).
 *                              Shape follows the element's border-radius (rounded rectangles).
 *   data-light="translucent"   lets some light through; see translucent mode below
 *       data-light-transmit="0.5"   how much light passes (0..1)
 *       data-light-diffuse="0.8"    how much the beam is scattered behind it (0..1)
 *       data-light-tint="#7fb0ff"   colour imparted to light passing through
 *   data-light="receives"      "affectable": the engine writes CSS variables on it each frame
 *       --li  light intensity 0..1      --la  angle (deg) pointing AWAY from the light
 *       --lx / --ly  where the light projects onto the element (percent)
 *   Tokens combine: data-light="opaque receives".
 *
 * JS API:  BBLight.init({ rayCanvas, flareCanvas })
 *          BBLight.setPreset('splash' | 'home', { restart })
 *          BBLight.setSource({ x, y })                       // normalised viewport point
 *          BBLight.setSource({ el, at:[0,0], offset:[-8,-8] }) // anchored to an element
 *          BBLight.pause('playback') / BBLight.resume('playback')   // reasons are counted as a set
 *          BBLight.setConfig({ fpsCap, renderScale, translucent, intensity, flare, motion, followFocus })
 *
 * Translucent mode (config.translucent):
 *   'tint'      glass imparts its colour, barely dims, no scatter
 *   'dim-blur'  glass dims and scatters (sharp rays become a soft glow), no colour
 *   'both'      all of the above
 */
(function (global) {
  'use strict';

  var MAXO = 32;          // max occluders sent to the shader
  var SOFT_CSS = 5;       // base penumbra width, css px (derived from config.softness each frame)
  var SPREAD = 0.12;      // penumbra growth per px travelled behind an occluder (derived too)
  var STORE_KEY = 'bb-light-config-v1';

  var DEFAULTS = {
    fpsCap: 30,           // 0 = uncapped (display refresh rate)
    renderScale: 0.5,     // ray canvas resolution relative to css px
    translucent: 'both',  // 'tint' | 'dim-blur' | 'both'
    softness: 0.65,       // shadow feathering 0..1
    intensity: 1,
    flare: true,
    motion: true,         // false = a still frame, no animation loop
    followFocus: true     // app-level: light sits at the focused tile
  };

  var PRESETS = {
    splash: { col1: [1.0, 0.78, 0.45], col2: [0.50, 0.66, 1.0], intensity: 1.0, haze: 0.2, spikes: 0.9, streaks: 0.85, reach: 0.5, flare: 1.0, ghosts: 1.0 },
    home:   { col1: [1.0, 0.88, 0.66], col2: [0.55, 0.70, 1.0], intensity: 0.95, haze: 0.25, spikes: 0.35, streaks: 0.9, reach: 0.45, flare: 0.55, ghosts: 0.4 }
  };
  var NUM_KEYS = ['intensity', 'haze', 'spikes', 'streaks', 'reach', 'flare', 'ghosts'];

  // ---------------------------------------------------------------- shaders
  var VERT = 'attribute vec2 aPos; void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }';

  var FRAG = [
    'precision highp float;',
    '#define MAXO ' + MAXO,
    'uniform vec2 uRes; uniform vec2 uLight; uniform float uTime;',
    'uniform vec3 uCol1; uniform vec3 uCol2;',
    'uniform float uInt, uHaze, uSpikes, uStreaks, uReach, uSoft, uSpread;',
    'uniform vec3 uMode;            // x tint, y dim, z diffuse',
    'uniform int uCount;',
    'uniform vec4 uRect[MAXO];      // x0,y0,x1,y1 (canvas px, top-left origin)',
    'uniform vec4 uProp[MAXO];      // transmit, diffuse, opaque(1/0), corner radius (canvas px)',
    'uniform vec3 uTint[MAXO];',
    '',
    'float hash(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453); }',
    'float hash2(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    '',
    '// periodic angular value-noise: thin streaks that each pulse on their own phase',
    'float streak(float a, float cells, float speed, float seed, float sharp){',
    '  float x = a * (cells / 6.28318530718) + uTime * speed;',
    '  float i = floor(x); float f = fract(x);',
    '  float h0 = hash(mod(i, cells) + seed);',
    '  float h1 = hash(mod(i + 1.0, cells) + seed);',
    '  float p0 = 0.5 + 0.5 * sin(uTime * (0.35 + 0.5 * h0) + h0 * 31.4);',
    '  float p1 = 0.5 + 0.5 * sin(uTime * (0.35 + 0.5 * h1) + h1 * 31.4);',
    '  float v = mix(h0 * p0, h1 * p1, f * f * (3.0 - 2.0 * f));',
    '  return pow(clamp(v, 0.0, 1.0), sharp);',
    '}',
    '',
    'vec2 slab(vec4 r, vec2 O, vec2 Di){',
    '  vec2 t0 = (r.xy - O) * Di; vec2 t1 = (r.zw - O) * Di;',
    '  vec2 a = min(t0, t1); vec2 b = max(t0, t1);',
    '  return vec2(max(a.x, a.y), min(b.x, b.y));',
    '}',
    'void hit(inout vec2 iv, vec2 s){ if (s.x < s.y) { iv.x = min(iv.x, s.x); iv.y = max(iv.y, s.y); } }',
    'void circ(inout vec2 iv, vec2 C, float R, vec2 O, vec2 D, float a){',
    '  vec2 oc = O - C; float b = dot(D, oc); float c = dot(oc, oc) - R * R;',
    '  float disc = b * b - a * c;',
    '  if (disc > 0.0) { float sq = sqrt(disc); hit(iv, vec2((-b - sq) / a, (-b + sq) / a)); }',
    '}',
    '',
    'void main(){',
    '  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);',
    '  vec2 dv = p - uLight;',
    '  float len = length(dv);',
    '  float H = uRes.y;',
    '  float dn = len / H;',
    '  float ang = atan(dv.y, dv.x + 1e-5);',
    '',
    '  // ---- visibility: walk every occluder as a segment-vs-box (slab) test',
    '  vec2 d = vec2(abs(dv.x) < 1e-3 ? 1e-3 : dv.x, abs(dv.y) < 1e-3 ? 1e-3 : dv.y);',
    '  float vis = 1.0; vec3 tint = vec3(1.0); float diff = 0.0;',
    '  for (int i = 0; i < MAXO; i++) {',
    '    if (i >= uCount) break;',
    '    vec4 r = uRect[i];',
    '    vec2 Di = 1.0 / d;',
    '    vec2 iv = slab(r, uLight, Di);            // cheap bounding-box reject first',
    '    if (min(iv.y, 1.0) - max(iv.x, 0.0) <= 0.0) continue;',
    '    float rad = uProp[i].w;',
    '    if (rad > 0.5) {                          // rounded rect = 2 rects + 4 corner circles',
    '      iv = vec2(1e9, -1e9);',
    '      hit(iv, slab(vec4(r.x, r.y + rad, r.z, r.w - rad), uLight, Di));',
    '      hit(iv, slab(vec4(r.x + rad, r.y, r.z - rad, r.w), uLight, Di));',
    '      float aa = dot(d, d);',
    '      circ(iv, vec2(r.x + rad, r.y + rad), rad, uLight, d, aa);',
    '      circ(iv, vec2(r.z - rad, r.y + rad), rad, uLight, d, aa);',
    '      circ(iv, vec2(r.x + rad, r.w - rad), rad, uLight, d, aa);',
    '      circ(iv, vec2(r.z - rad, r.w - rad), rad, uLight, d, aa);',
    '      if (iv.x >= iv.y) continue;',
    '    }',
    '    float tn = iv.x; float tf = iv.y;',
    '    float a0 = max(tn, 0.0); float a1 = min(tf, 1.0);',
    '    float chord = (a1 - a0) * len;           // px of the ray inside the shape',
    '    if (chord <= 0.0) continue;',
    '    float after = max(0.0, 1.0 - tf) * len;  // distance travelled behind it',
    '    float soft = uSoft + after * uSpread;    // penumbra widens with distance',
    '    float m = smoothstep(0.0, soft, chord);',
    '    vec4 pr = uProp[i];',
    '    if (pr.z > 0.5) { vis *= 1.0 - m; }',
    '    else {',
    '      float T = mix(0.92, pr.x, uMode.y);',
    '      vis *= mix(1.0, T, m);',
    '      tint *= mix(vec3(1.0), uTint[i], m * uMode.x);',
    '      diff = max(diff, m * pr.y * uMode.z);',
    '    }',
    '  }',
    '',
    '  // ---- beam pattern',
    '  float rot = uTime * 0.02;',
    '  float rf  = exp(-dn / uReach);',
    '  float rfs = exp(-dn / (uReach * 0.45));',
    '  float rfl = exp(-dn / (uReach * 1.4));',
    '  float c4 = max(0.5 + 0.5 * cos(4.0 * (ang - rot)), 0.0);',
    '  float c8 = max(0.5 + 0.5 * cos(8.0 * (ang + rot * 1.7 + 0.4)), 0.0);',
    '  float spikes = (pow(c4, 260.0) * rfl + 0.45 * pow(c8, 180.0) * rfs) * uSpikes;',
    '  float st = streak(ang, 28.0, 0.012, 1.0, 3.0) * 0.9',
    '           + streak(ang, 64.0, -0.018, 7.0, 4.0) * 0.6',
    '           + streak(ang, 11.0, 0.006, 3.0, 2.0) * 0.5;',
    '  float streaks = st * rfs * uStreaks;',
    '  float sharpBeam = spikes + streaks;',
    '  float softBeam = (0.32 * uStreaks + 0.2 * uSpikes) * rfs;',
    '  float beam = mix(sharpBeam, softBeam, diff);   // diffusion replaces sharp rays with haze',
    '',
    '  float glow = 1.0 / (1.0 + pow(dn / 0.05, 2.0));',
    '  float haze = uHaze / (1.0 + pow(dn / (uReach * 0.8), 2.0)) + diff * 0.25 * rfs;',
    '',
    '  vec3 col = uCol1 * glow * 0.9 + uCol2 * (beam * 0.3 + haze * 0.55) + uCol1 * beam * 0.75;',
    '  col *= vis * tint * uInt * (1.0 + 0.05 * sin(uTime * 1.1));',
    '  col = 1.0 - exp(-col * 1.5);',
    '  col += (hash2(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;   // dither, avoids banding',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  // ------------------------------------------------------------------ state
  var S = {
    inited: false,
    cfg: Object.assign({}, DEFAULTS),
    rayCanvas: null, flareCanvas: null, gl: null, prog: null, loc: {}, fctx: null,
    cssW: 1, cssH: 1, dpr: 1,
    cur: null, tgt: null, preset: 'home',
    source: { x: 0.34, y: -0.08 },
    light: null,            // eased light position (css px)
    snap: true,
    targets: [], dirty: true, io: null, targetMap: new Map(),
    paused: new Set(), raf: 0, last: 0, simT: 0,
    reduceMQ: null,
    stillRaf: 0, settleTimer: 0, resizeRaf: 0,
    persist: true, cleanups: [], observer: null, buffer: null, needsResize: false,
    frames: 0, fps: 0, fpsT: 0, occCount: 0, rcvCount: 0,
    rectArr: new Float32Array(MAXO * 4),
    propArr: new Float32Array(MAXO * 4),
    tintArr: new Float32Array(MAXO * 3),
    glOK: false
  };

  function clone(p) { return { col1: p.col1.slice(), col2: p.col2.slice(), intensity: p.intensity, haze: p.haze, spikes: p.spikes, streaks: p.streaks, reach: p.reach, flare: p.flare, ghosts: p.ghosts }; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smoothstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function num(v, d) { var n = parseFloat(v); return isNaN(n) ? d : n; }
  function parseColor(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
    if (!m) return [1, 1, 1];
    var n = parseInt(m[1], 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }

  // ------------------------------------------------------------------ setup
  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('[BBLight] shader error:', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  }

  function initGL() {
    var gl = S.rayCanvas.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) { console.error('[BBLight] WebGL unavailable'); return false; }
    var vs = compile(gl, gl.VERTEX_SHADER, VERT), fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) { if (vs) gl.deleteShader(vs); if (fs) gl.deleteShader(fs); return false; }
    var prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('[BBLight] link error:', gl.getProgramInfoLog(prog));
      gl.deleteShader(vs); gl.deleteShader(fs); gl.deleteProgram(prog);
      return false;
    }
    gl.detachShader(prog, vs); gl.detachShader(prog, fs);
    gl.deleteShader(vs); gl.deleteShader(fs);
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    ['uRes', 'uLight', 'uTime', 'uCol1', 'uCol2', 'uInt', 'uHaze', 'uSpikes', 'uStreaks', 'uReach', 'uSoft', 'uSpread', 'uMode', 'uCount', 'uRect', 'uProp', 'uTint']
      .forEach(function (n) { S.loc[n] = gl.getUniformLocation(prog, n); });
    S.gl = gl; S.prog = prog; S.buffer = buf;
    return true;
  }

  function resize() {
    if (S.paused.size) { S.needsResize = true; return; }
    S.needsResize = false;
    var W = global.innerWidth, H = global.innerHeight;
    S.cssW = W; S.cssH = H;
    var rs = S.cfg.renderScale;
    S.rayCanvas.width = Math.max(2, Math.round(W * rs));
    S.rayCanvas.height = Math.max(2, Math.round(H * rs));
    if (S.gl) S.gl.viewport(0, 0, S.rayCanvas.width, S.rayCanvas.height);
    S.dpr = Math.min(global.devicePixelRatio || 1, 1.5);
    S.flareCanvas.width = Math.round(W * S.dpr);
    S.flareCanvas.height = Math.round(H * S.dpr);
    requestStill();
  }

  function scanTargets() {
    var old = new Map();
    S.targets.forEach(function (t) { old.set(t.el, t); });
    S.targets = [];
    if (!S.io && global.IntersectionObserver) {
      // Only targets within ~300px of the viewport are measured each frame (large Jellyfin libraries have hundreds of cards)
      S.io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { var t = S.targetMap.get(e.target); if (t) t.vis = e.isIntersecting; });
        requestStill();
      }, { rootMargin: '300px' });
    }
    document.querySelectorAll('[data-light]').forEach(function (el) {
      var tk = el.getAttribute('data-light').split(/\s+/);
      var prev = old.get(el);          // keep smoothed light values so rescans never cause a flicker
      S.targets.push({
        el: el, cache: prev ? prev.cache : null, rad0: prev ? prev.rad0 : null, radAge: prev ? prev.radAge : 99,
        opaque: tk.indexOf('opaque') >= 0,
        translucent: tk.indexOf('translucent') >= 0,
        receives: tk.indexOf('receives') >= 0,
        transmit: num(el.dataset.lightTransmit, 0.55),
        diffuse: num(el.dataset.lightDiffuse, 0.8),
        tint: parseColor(el.dataset.lightTint || '#ffffff'),
        rect: null, rad: 0, li: prev ? prev.li : 0, vis: prev ? prev.vis : true
      });
      var nt = S.targets[S.targets.length - 1];
      S.targetMap.set(el, nt);
      if (!prev && S.io) S.io.observe(el);
    });
    old.forEach(function (t, el) { if (S.targetMap.get(el) === t && S.targets.indexOf(t) < 0) { S.targetMap.delete(el); if (S.io) S.io.unobserve(el); } });
    S.dirty = false;
  }

  // -------------------------------------------------------- light + params
  function resolveSource() {
    var s = S.source;
    if (s.el && s.el.isConnected) {
      var b = s.el.getBoundingClientRect();
      if (!b.width && !b.height) return null;
      var at = s.at || [0.5, 0.5], off = s.offset || [0, 0];
      return { x: b.left + b.width * at[0] + off[0], y: b.top + b.height * at[1] + off[1] };
    }
    return { x: (s.x === undefined ? 0.34 : s.x) * S.cssW, y: (s.y === undefined ? -0.08 : s.y) * S.cssH };
  }

  function easeParams(dt, snap) {
    var k = snap ? 1 : 1 - Math.exp(-dt * 3.0), c = S.cur, t = S.tgt, i;
    NUM_KEYS.forEach(function (key) { c[key] += (t[key] - c[key]) * k; });
    for (i = 0; i < 3; i++) { c.col1[i] += (t.col1[i] - c.col1[i]) * k; c.col2[i] += (t.col2[i] - c.col2[i]) * k; }
  }

  function updateLight(dt, snap) {
    var target = resolveSource();
    if (!target) target = S.light || { x: S.cssW / 2, y: S.cssH / 2 };
    if (!S.light) S.light = { x: target.x, y: target.y };
    var k = (snap || S.snap) ? 1 : 1 - Math.exp(-dt * 7.0);
    S.light.x += (target.x - S.light.x) * k;
    S.light.y += (target.y - S.light.y) * k;
    S.snap = false;
    var wx = 0, wy = 0;
    if (!reduced()) {
      var t = S.simT;
      wx = 6 * Math.sin(t * 0.37) + 4 * Math.sin(t * 0.91 + 1);
      wy = 5 * Math.sin(t * 0.29 + 2) + 3 * Math.sin(t * 0.77);
    }
    return { x: S.light.x + wx, y: S.light.y + wy };
  }

  // -------------------------------------------------- occluders / receivers
  function buildOccluders(L) {
    var arr = [], pad = 2;
    S.targets.forEach(function (t) {
      var r = t.rect;
      if (!r || !(t.opaque || t.translucent)) return;
      if (L.x > r.left - pad && L.x < r.right + pad && L.y > r.top - pad && L.y < r.bottom + pad) return; // light is "in front of" it
      var cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
      arr.push({ t: t, rad: t.rad, l: r.left, tp: r.top, r: r.right, b: r.bottom, d: (cx - L.x) * (cx - L.x) + (cy - L.y) * (cy - L.y) });
    });
    if (arr.length > MAXO) { arr.sort(function (a, b) { return a.d - b.d; }); arr.length = MAXO; }
    return arr;
  }

  function modeFlags() {
    var m = S.cfg.translucent;
    return { tint: m === 'dim-blur' ? 0 : 1, dim: m === 'tint' ? 0 : 1, diff: m === 'tint' ? 0 : 1 };
  }

  // CPU twin of the shader's rounded-rect test: result interval in IVa/IVb (ray parameter t)
  var IVa = 0, IVb = 0, sA = 0, sB = 0, uA = 0, uB = 0;
  function slabJS(x0, y0, x1, y1, ox, oy, dix, diy) {
    var a = (x0 - ox) * dix, b = (x1 - ox) * dix, c = (y0 - oy) * diy, d = (y1 - oy) * diy;
    sA = Math.max(Math.min(a, b), Math.min(c, d)); sB = Math.min(Math.max(a, b), Math.max(c, d));
  }
  function acc(a, b) { if (a < b) { if (a < uA) uA = a; if (b > uB) uB = b; } }
  function circJS(cx, cy, R, ox, oy, dx, dy, aa) {
    var ocx = ox - cx, ocy = oy - cy, b = dx * ocx + dy * ocy, c = ocx * ocx + ocy * ocy - R * R, disc = b * b - aa * c;
    if (disc > 0) { var sq = Math.sqrt(disc); acc((-b - sq) / aa, (-b + sq) / aa); }
  }
  function rrInterval(o, ox, oy, dx, dy) {
    var dix = 1 / dx, diy = 1 / dy;
    slabJS(o.l, o.tp, o.r, o.b, ox, oy, dix, diy);
    if (Math.min(sB, 1) - Math.max(sA, 0) <= 0) return false;
    var rad = o.rad;
    if (rad > 0.5) {
      uA = Infinity; uB = -Infinity;
      slabJS(o.l, o.tp + rad, o.r, o.b - rad, ox, oy, dix, diy); acc(sA, sB);
      slabJS(o.l + rad, o.tp, o.r - rad, o.b, ox, oy, dix, diy); acc(sA, sB);
      var aa = dx * dx + dy * dy;
      circJS(o.l + rad, o.tp + rad, rad, ox, oy, dx, dy, aa); circJS(o.r - rad, o.tp + rad, rad, ox, oy, dx, dy, aa);
      circJS(o.l + rad, o.b - rad, rad, ox, oy, dx, dy, aa); circJS(o.r - rad, o.b - rad, rad, ox, oy, dx, dy, aa);
      if (uA >= uB) return false;
      IVa = uA; IVb = uB;
    } else { IVa = sA; IVb = sB; }
    return true;
  }

  // CPU twin of the shader's visibility loop, used for receivers
  function visAt(L, qx, qy, occ, skip, mode) {
    var dx = qx - L.x, dy = qy - L.y, len = Math.sqrt(dx * dx + dy * dy);
    var v = 1, tr = 1, tg = 1, tb = 1;
    if (len < 0.5) return { v: v, tr: tr, tg: tg, tb: tb };
    var ddx = Math.abs(dx) < 1e-3 ? 1e-3 : dx, ddy = Math.abs(dy) < 1e-3 ? 1e-3 : dy;
    for (var i = 0; i < occ.length; i++) {
      var o = occ[i];
      if (o.t === skip) continue;
      if (qx > o.l && qx < o.r && qy > o.tp && qy < o.b) continue; // receiver sits inside this panel
      if (!rrInterval(o, L.x, L.y, ddx, ddy)) continue;
      var tn = IVa, tf = IVb;
      var chord = (Math.min(tf, 1) - Math.max(tn, 0)) * len;
      if (chord <= 0) continue;
      var after = Math.max(0, 1 - tf) * len;
      var m = smoothstep(0, SOFT_CSS + after * SPREAD, chord);
      if (o.t.opaque) { v *= 1 - m; }
      else {
        var T = 0.92 + (o.t.transmit - 0.92) * mode.dim;
        v *= 1 + (T - 1) * m;
        var a = m * mode.tint;
        tr *= 1 + (o.t.tint[0] - 1) * a; tg *= 1 + (o.t.tint[1] - 1) * a; tb *= 1 + (o.t.tint[2] - 1) * a;
      }
    }
    return { v: v, tr: tr, tg: tg, tb: tb };
  }

  function updateReceivers(L, occ, dt, snap) {
    var P = S.cur, mode = modeFlags(), n = 0;
    var reach = P.reach * S.cssH * 0.55;
    var k = snap ? 1 : 1 - Math.exp(-dt * 10);
    S.targets.forEach(function (t) {
      if (!t.receives || !t.rect) return;
      n++;
      var r = t.rect;
      var qx = clamp(L.x, r.left, r.right), qy = clamp(L.y, r.top, r.bottom);
      var dist = Math.hypot(qx - L.x, qy - L.y);
      var vis = visAt(L, qx, qy, occ, t, mode);
      var I = clamp(P.intensity * S.cfg.intensity / (1 + (dist / reach) * (dist / reach)) * vis.v * 1.15, 0, 1.2);
      t.li += (I - t.li) * k;
      var cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
      var angle = Math.atan2(-(L.x - cx), (L.y - cy)) * 180 / Math.PI;  // points away from the light
      var lx = clamp((L.x - r.left) / r.width * 100, -60, 160), ly = clamp((L.y - r.top) / r.height * 100, -60, 160);
      var st = t.el.style, cache = t.cache || (t.cache = {});
      if (Math.abs((cache.li || 0) - t.li) > 0.004) { st.setProperty('--li', t.li.toFixed(3)); cache.li = t.li; }
      if (Math.abs((cache.la || 0) - angle) > 0.5) { st.setProperty('--la', angle.toFixed(1) + 'deg'); cache.la = angle; }
      if (Math.abs((cache.lx || 0) - lx) > 0.5 || Math.abs((cache.ly || 0) - ly) > 0.5) {
        st.setProperty('--lx', lx.toFixed(1) + '%'); st.setProperty('--ly', ly.toFixed(1) + '%'); cache.lx = lx; cache.ly = ly;
      }
    });
    S.rcvCount = n;
  }

  // ----------------------------------------------------------------- render
  function renderRays(L, occ) {
    var gl = S.gl; if (!gl) return;
    var W = S.rayCanvas.width, H = S.rayCanvas.height, sx = W / S.cssW, sy = H / S.cssH, c = S.cur, mode = modeFlags();
    var R = S.rectArr, Pp = S.propArr, T = S.tintArr, i;
    R.fill(0); Pp.fill(0); T.fill(1);
    for (i = 0; i < occ.length; i++) {
      var o = occ[i];
      R[i * 4] = o.l * sx; R[i * 4 + 1] = o.tp * sy; R[i * 4 + 2] = o.r * sx; R[i * 4 + 3] = o.b * sy;
      Pp[i * 4] = o.t.transmit; Pp[i * 4 + 1] = o.t.diffuse; Pp[i * 4 + 2] = o.t.opaque ? 1 : 0; Pp[i * 4 + 3] = o.rad * sx;
      T[i * 3] = o.t.tint[0]; T[i * 3 + 1] = o.t.tint[1]; T[i * 3 + 2] = o.t.tint[2];
    }
    S.occCount = occ.length;
    var u = S.loc;
    gl.uniform2f(u.uRes, W, H);
    gl.uniform2f(u.uLight, L.x * sx, L.y * sy);
    gl.uniform1f(u.uTime, S.simT);
    gl.uniform3f(u.uCol1, c.col1[0], c.col1[1], c.col1[2]);
    gl.uniform3f(u.uCol2, c.col2[0], c.col2[1], c.col2[2]);
    gl.uniform1f(u.uInt, c.intensity * S.cfg.intensity);
    gl.uniform1f(u.uHaze, c.haze);
    gl.uniform1f(u.uSpikes, c.spikes);
    gl.uniform1f(u.uStreaks, c.streaks);
    gl.uniform1f(u.uReach, c.reach);
    gl.uniform1f(u.uSoft, SOFT_CSS * sx);
    gl.uniform1f(u.uSpread, SPREAD);
    gl.uniform3f(u.uMode, mode.tint, mode.dim, mode.diff);
    gl.uniform1i(u.uCount, occ.length);
    gl.uniform4fv(u.uRect, R); gl.uniform4fv(u.uProp, Pp); gl.uniform3fv(u.uTint, T);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function rgb(a, k) { return Math.round(a[0] * 255) + ',' + Math.round(a[1] * 255) + ',' + Math.round(a[2] * 255); }

  function radial(ctx, x, y, r, stops) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
  }

  function streakShape(ctx, x, y, len, thick, rot, color, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(len, thick);
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(' + color + ',' + alpha + ')'); g.addColorStop(1, 'rgba(' + color + ',0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 6.2832); ctx.fill(); ctx.restore();
  }

  var GHOSTS = [
    { g: 0.35, r: 0.05, c: '120,170,255' }, { g: 0.62, r: 0.10, c: '120,255,200' },
    { g: 1.00, r: 0.035, c: '190,140,255' }, { g: 1.38, r: 0.08, c: '255,170,110' },
    { g: 1.75, r: 0.13, c: '110,200,255' }
  ];

  function renderFlare(L) {
    var ctx = S.fctx, W = S.cssW, H = S.cssH, c = S.cur;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S.flareCanvas.width, S.flareCanvas.height);
    var strength = c.flare * (S.cfg.flare ? S.cfg.flareStrength || 1 : 0);
    if (strength < 0.01) return;
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    var t = S.simT, pulse = 1 + 0.06 * Math.sin(t * 1.3) + 0.04 * Math.sin(t * 2.7 + 1), k = strength * pulse * Math.min(1.2, S.cfg.intensity);
    var warm = rgb(c.col1), x = L.x, y = L.y, rot = reduced() ? 0 : t * 0.015;

    radial(ctx, x, y, 0.17 * H, [[0, 'rgba(' + warm + ',' + (0.26 * k) + ')'], [0.4, 'rgba(' + warm + ',' + (0.08 * k) + ')'], [1, 'rgba(' + warm + ',0)']]);
    radial(ctx, x, y, 0.05 * H, [[0, 'rgba(255,252,240,' + Math.min(1, 0.95 * k) + ')'], [0.25, 'rgba(255,220,160,' + 0.6 * k + ')'], [1, 'rgba(255,170,80,0)']]);
    // cross spikes + diagonals
    var len = 0.15 * W;
    streakShape(ctx, x, y, len, 2.4, rot, '255,236,200', 0.85 * k);
    streakShape(ctx, x, y, len * 0.9, 2.4, rot + Math.PI / 2, '255,236,200', 0.8 * k);
    streakShape(ctx, x, y, len * 0.5, 1.6, rot + Math.PI / 4, '255,220,170', 0.4 * k);
    streakShape(ctx, x, y, len * 0.5, 1.6, rot - Math.PI / 4, '255,220,170', 0.4 * k);
    // anamorphic streak
    streakShape(ctx, x, y, 0.3 * W, 0.012 * H, 0, '120,170,255', 0.22 * k);
    // chromatic halo
    var hr = 0.1 * H;
    radial(ctx, x, y, hr, [[0, 'rgba(0,0,0,0)'], [0.74, 'rgba(0,0,0,0)'], [0.84, 'rgba(255,80,80,' + 0.1 * k + ')'], [0.91, 'rgba(80,255,120,' + 0.1 * k + ')'], [0.97, 'rgba(80,120,255,' + 0.12 * k + ')'], [1, 'rgba(0,0,0,0)']]);
    // ghosts along the lens axis (light -> screen centre)
    var vx = W / 2 - x, vy = H / 2 - y, diag = Math.sqrt(W * W + H * H);
    var gk = k * c.ghosts * smoothstep(0.04, 0.3, Math.sqrt(vx * vx + vy * vy) / diag);
    if (gk > 0.01) {
      GHOSTS.forEach(function (g) {
        var gx = x + vx * g.g, gy = y + vy * g.g, r = g.r * H;
        radial(ctx, gx, gy, r, [[0, 'rgba(' + g.c + ',' + 0.02 * gk + ')'], [0.7, 'rgba(' + g.c + ',' + 0.05 * gk + ')'], [0.9, 'rgba(' + g.c + ',' + 0.16 * gk + ')'], [1, 'rgba(' + g.c + ',0)']]);
      });
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // The element's real border-radius, corrected for CSS transforms (e.g. the focused tile's scale)
  function updateRadius(t, b) {
    if (!t.rad0 || ++t.radAge > 30) {
      var v = getComputedStyle(t.el).borderTopLeftRadius.split(' ')[0] || '0px';
      t.rad0 = v.indexOf('%') >= 0 ? { pct: parseFloat(v) / 100 } : { px: parseFloat(v) || 0 };
      t.radAge = 0;
    }
    var rad = t.rad0.pct !== undefined ? t.rad0.pct * Math.min(b.width, b.height)
                                        : t.rad0.px * (b.width / (t.el.offsetWidth || b.width));
    t.rad = Math.min(rad, Math.min(b.width, b.height) / 2);
  }

  // ------------------------------------------------------------------ frame
  function frame(dt, still) {
    if (!S.inited || S.paused.size) return;
    if (S.dirty) scanTargets();
    if (!still) S.simT += dt;
    SOFT_CSS = 4 + 36 * S.cfg.softness;
    SPREAD = 0.04 + 0.4 * S.cfg.softness;
    S.targets.forEach(function (t) {
      if (!t.vis || t.el.closest('[data-light-hidden]')) { t.rect = null; return; }
      var b = t.el.getBoundingClientRect();
      t.rect = (b.width < 1 || b.height < 1) ? null : b;
      if (t.rect && (t.opaque || t.translucent)) updateRadius(t, b);
    });
    easeParams(dt, still);
    var L = updateLight(dt, still);
    var occ = buildOccluders(L);
    renderRays(L, occ);
    renderFlare(L);
    updateReceivers(L, occ, dt, still);
    S.frames++;
  }

  function loop(now) {
    if (!S.inited || S.paused.size || reduced()) { S.raf = 0; return; }
    S.raf = requestAnimationFrame(loop);
    var cap = S.cfg.fpsCap;
    if (cap > 0 && S.last && now - S.last < 1000 / cap - 2) return;
    var dt = S.last ? Math.min((now - S.last) / 1000, 0.1) : 1 / 60;
    S.last = now;
    frame(dt, false);
    if (now - S.fpsT >= 1000) { S.fps = Math.round(S.frames * 1000 / (now - S.fpsT)); S.frames = 0; S.fpsT = now; }
  }

  function reduced() { return !S.cfg.motion || (S.reduceMQ && S.reduceMQ.matches); }

  function updateRun() {
    var should = S.inited && S.paused.size === 0 && !reduced();
    if (S.paused.size || should) cancelStill();
    if (should && !S.raf) { S.last = 0; S.fpsT = performance.now(); S.frames = 0; S.raf = requestAnimationFrame(loop); }
    else if (!should && S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; S.fps = 0; }
    document.documentElement.dataset.lightPaused = S.paused.size ? Array.from(S.paused).join(',') : '';
    if (!should && S.inited) requestStill();
  }

  function cancelStill() {
    cancelAnimationFrame(S.stillRaf); S.stillRaf = 0;
    clearTimeout(S.settleTimer); S.settleTimer = 0;
  }

  // Still frames are for reduced motion only. Paused means no rendering at all.
  function requestStill() {
    if (!S.inited || S.paused.size || S.raf || S.stillRaf) return;
    S.stillRaf = requestAnimationFrame(function () {
      S.stillRaf = 0;
      if (!S.inited || S.paused.size || S.raf) return;
      frame(1 / 60, true);
      clearTimeout(S.settleTimer);
      S.settleTimer = setTimeout(function () {
        S.settleTimer = 0;
        if (!S.raf) frame(1 / 60, true);
      }, 380); // let CSS transitions settle
    });
  }

  // -------------------------------------------------------------- public API
  function loadConfig() {
    try { var raw = localStorage.getItem(STORE_KEY); if (raw) Object.assign(S.cfg, JSON.parse(raw)); } catch (e) { /* ignore */ }
  }
  function saveConfig() { if (S.persist) try { localStorage.setItem(STORE_KEY, JSON.stringify(S.cfg)); } catch (e) { /* ignore */ } }

  function listen(target, name, fn, options) {
    target.addEventListener(name, fn, options);
    S.cleanups.push(function () { target.removeEventListener(name, fn, options); });
  }

  var BBLight = {
    init: function (opts) {
      if (S.inited) return BBLight;
      S.rayCanvas = opts.rayCanvas; S.flareCanvas = opts.flareCanvas;
      S.fctx = S.flareCanvas.getContext('2d');
      S.persist = opts.persist !== false;
      S.cfg = Object.assign({}, DEFAULTS);
      if (S.persist) loadConfig();
      Object.assign(S.cfg, opts.config || {});
      S.glOK = initGL();
      S.cur = clone(PRESETS[S.preset]); S.tgt = clone(PRESETS[S.preset]);
      S.reduceMQ = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
      if (S.reduceMQ && S.reduceMQ.addEventListener) listen(S.reduceMQ, 'change', updateRun);
      else if (S.reduceMQ && S.reduceMQ.addListener) {
        S.reduceMQ.addListener(updateRun);
        S.cleanups.push(function () { S.reduceMQ.removeListener(updateRun); });
      }
      document.documentElement.dataset.lightTranslucent = S.cfg.translucent;
      S.inited = true;
      if (document.hidden) S.paused.add('hidden');
      listen(global, 'resize', function () {
        if (S.paused.size) { S.needsResize = true; return; }
        cancelAnimationFrame(S.resizeRaf);
        S.resizeRaf = requestAnimationFrame(function () { S.resizeRaf = 0; if (S.inited && !S.paused.size) resize(); });
      });
      listen(document, 'visibilitychange', function () { document.hidden ? BBLight.pause('hidden') : BBLight.resume('hidden'); });
      listen(document, 'scroll', requestStill, true);
      S.observer = new MutationObserver(function (recs) {
        var need = false;
        for (var i = 0; i < recs.length && !need; i++) {
          var r = recs[i];
          if (r.type === 'attributes') { need = true; break; }
          var nodes = Array.prototype.slice.call(r.addedNodes).concat(Array.prototype.slice.call(r.removedNodes));
          for (var j = 0; j < nodes.length; j++) {
            var n = nodes[j];
            if (n.nodeType === 1 && (n.hasAttribute('data-light') || n.querySelector('[data-light]'))) { need = true; break; }
          }
        }
        if (need) { S.dirty = true; requestStill(); }
      });
      S.observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-light'] });
      resize();
      updateRun();
      return BBLight;
    },
    setPreset: function (name, opts) {
      if (!PRESETS[name]) return;
      S.preset = name; S.tgt = clone(PRESETS[name]);
      if (opts && opts.restart) { S.cur.intensity = 0; S.cur.flare = 0; }
      if (opts && opts.snap) S.cur = clone(PRESETS[name]);
      requestStill();
    },
    setSource: function (spec, opts) {
      S.source = spec;
      if (opts && opts.snap) S.snap = true;
      requestStill();
    },
    pause: function (reason) {
      S.paused.add(reason || 'manual');
      cancelAnimationFrame(S.resizeRaf); S.resizeRaf = 0;
      updateRun();
    },
    resume: function (reason) {
      S.paused.delete(reason || 'manual');
      if (S.inited && !S.paused.size && (S.needsResize || S.cssW !== global.innerWidth || S.cssH !== global.innerHeight)) resize();
      updateRun();
    },
    isPaused: function () { return S.paused.size > 0; },
    setConfig: function (partial) {
      var old = S.cfg.renderScale;
      Object.assign(S.cfg, partial);
      saveConfig();
      document.documentElement.dataset.lightTranslucent = S.cfg.translucent;
      if (S.cfg.renderScale !== old) resize();
      updateRun();
      requestStill();
    },
    getConfig: function () { return Object.assign({}, S.cfg); },
    stats: function () {
      return { fps: S.fps, occluders: S.occCount, receivers: S.rcvCount, paused: Array.from(S.paused), still: !S.raf, webgl: S.glOK,
               raySize: S.rayCanvas ? S.rayCanvas.width + '×' + S.rayCanvas.height : '' };
    },
    refresh: function () { S.dirty = true; S.targets.forEach(function (t) { t.cache = null; }); requestStill(); },
    destroy: function () {
      S.inited = false;
      cancelAnimationFrame(S.raf); S.raf = 0;
      cancelAnimationFrame(S.resizeRaf); S.resizeRaf = 0;
      cancelStill();
      S.cleanups.forEach(function (cleanup) { cleanup(); }); S.cleanups = [];
      if (S.observer) S.observer.disconnect(); S.observer = null;
      if (S.io) S.io.disconnect(); S.io = null;
      S.targets.forEach(function (t) {
        ['--li', '--la', '--lx', '--ly'].forEach(function (key) { t.el.style.removeProperty(key); });
      });
      S.targets = []; S.targetMap.clear(); S.dirty = true;
      if (S.gl) { S.gl.deleteBuffer(S.buffer); S.gl.deleteProgram(S.prog); }
      S.gl = null; S.prog = null; S.glOK = false;
      S.light = null; S.snap = true; S.simT = 0; S.fps = 0; S.paused.clear();
      delete document.documentElement.dataset.lightPaused;
      delete document.documentElement.dataset.lightTranslucent;
    }
  };

  global.BBLight = BBLight;
})(window);
